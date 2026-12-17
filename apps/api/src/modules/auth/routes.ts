import argon2 from "argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { loginBody, registerBody } from "@tramia/contracts";
import { HttpError, conflict, unauthorized } from "../../lib/errors.ts";
import { requireUser, type SessionKind } from "../../plugins/auth.ts";

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// Hash de referencia para que «usuario inexistente» tarde lo mismo que «contraseña incorrecta».
const DUMMY_HASH = await argon2.hash("tramia-dummy-password", { type: argon2.argon2id });

const strictLimit = { rateLimit: { max: 10, timeWindow: "1 minute" } };

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const login = makeLogin(app);

  app.post("/register", { schema: { body: registerBody }, config: strictLimit }, async (req, reply) => {
    const email = req.body.email.toLowerCase();
    if (await app.prisma.user.findUnique({ where: { email } })) throw conflict("Ya hay una cuenta con ese correo");
    const user = await app.prisma.user.create({
      data: {
        email,
        displayName: req.body.displayName,
        passwordHash: await argon2.hash(req.body.password, { type: argon2.argon2id }),
        // La verificación por correo se activa cuando haya proveedor de correo configurado.
        status: "active",
      },
    });
    await app.createSession(req, reply, user.id, "web");
    return reply.code(201).send({ id: user.id, email: user.email, displayName: user.displayName, roles: [], permissions: [] });
  });


  app.post("/login", { schema: { body: loginBody }, config: strictLimit }, async (req, reply) => {
    const mobile = req.headers["x-tramia-client"] === "mobile";
    return login(mobile ? "mobile" : "web", req, reply);
  });

  app.post("/logout", async (req, reply) => {
    await app.destroySession(req, reply);
    return { ok: true };
  });

  app.get("/me", async (req) => requireUser(req).user);
};


const unauthorizedLogin = () => new HttpError(401, "invalid_credentials", "Correo o contraseña incorrectos");

function makeLogin(app: FastifyInstance) {
  return async function login(kind: SessionKind, req: FastifyRequest & { body: { email: string; password: string } }, reply: FastifyReply) {
    const email = req.body.email.toLowerCase();
    const user = await app.prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      await argon2.verify(DUMMY_HASH, req.body.password);
      throw unauthorizedLogin();
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpError(429, "locked", "Demasiados intentos. Prueba de nuevo en unos minutos.");
    }
    const ok = await argon2.verify(user.passwordHash, req.body.password);
    if (!ok) {
      const failed = user.failedLoginCount + 1;
      await app.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failed >= MAX_FAILED ? 0 : failed,
          lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      });
      throw unauthorizedLogin();
    }
    if (user.status !== "active") throw new HttpError(403, "inactive", "La cuenta no está activa");
    if (kind === "admin") {
      const count = await app.prisma.rolePermission.count({
        where: { permission: { key: "admin.access" }, role: { users: { some: { userId: user.id } } } },
      });
      if (count === 0) throw unauthorizedLogin();
    }
    await app.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    const token = await app.createSession(req, reply, user.id, kind);
    return token ? { token } : { ok: true };
  }
}

/** Rutas de sesión del panel: /v1/admin/auth (cookie tramia_admin, SameSite=Strict, 8 h / 30 min inactivo). */
export const adminAuthRoutes: FastifyPluginAsyncZod = async (app) => {
  const login = makeLogin(app);
  app.post("/login", { schema: { body: loginBody }, config: strictLimit }, async (req, reply) => login("admin", req, reply));
  app.post("/logout", async (req, reply) => {
    await app.destroySession(req, reply);
    return { ok: true };
  });
  app.get("/me", async (req) => {
    const auth = requireUser(req);
    if (auth.kind !== "admin") throw unauthorized();
    return auth.user;
  });
};
