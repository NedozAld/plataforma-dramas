// Sesiones opacas (no JWT): cookie HttpOnly en web y panel, Bearer en la app móvil.
// En la base solo se guarda el SHA-256 del token (docs/02 §seguridad).
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import type { PublicUser } from "@tramia/contracts";
import { forbidden, unauthorized } from "../lib/errors.ts";
import { hashToken, newToken } from "../lib/tokens.ts";

export type SessionKind = "web" | "admin" | "mobile";

export const COOKIE = { web: "tramia_session", admin: "tramia_admin", viewer: "tramia_vk" } as const;

const LIFETIME = {
  web: { absoluteMs: 30 * 24 * 3600_000, idleMs: null },
  mobile: { absoluteMs: 90 * 24 * 3600_000, idleMs: null },
  admin: { absoluteMs: 8 * 3600_000, idleMs: 30 * 60_000 },
} as const;

export interface AuthContext {
  user: PublicUser;
  sessionId: string;
  kind: SessionKind;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
    /** Identificador anónimo y estable del navegador (estadísticas y contador de anuncios). */
    viewerKey: string;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export default fp(async function authPlugin(app: FastifyInstance) {
  const cookieBase = {
    path: "/",
    httpOnly: true,
    secure: app.config.COOKIE_SECURE,
    domain: app.config.COOKIE_DOMAIN,
  };

  app.decorateRequest("auth", null);
  app.decorateRequest("viewerKey", "");

  app.addHook("onRequest", async (req, reply) => {
    // CSRF: toda petición que cambia datos con cookie debe llevar la cabecera propia del cliente.
    // Un formulario de otro sitio no puede añadirla sin pasar por CORS.
    if (!SAFE_METHODS.has(req.method) && (req.cookies[COOKIE.web] || req.cookies[COOKIE.admin])) {
      if (req.headers["x-tramia-client"] === undefined) {
        reply.code(403).send({ error: "csrf", message: "Falta la cabecera X-Tramia-Client" });
        return reply;
      }
    }

    // viewer_key: cookie anónima de larga duración; la app móvil la envía como cabecera.
    const headerVk = req.headers["x-viewer-key"];
    const cookieVk = req.cookies[COOKIE.viewer];
    const candidate = typeof headerVk === "string" ? headerVk : cookieVk;
    if (candidate && /^[0-9a-f-]{36}$/i.test(candidate)) {
      req.viewerKey = candidate.toLowerCase();
    } else {
      req.viewerKey = randomUUID();
      reply.setCookie(COOKIE.viewer, req.viewerKey, { ...cookieBase, sameSite: "lax", maxAge: 400 * 24 * 3600 });
    }

    const isAdminRoute = req.url.startsWith("/v1/admin");
    let token: string | undefined;
    let kind: SessionKind;
    const authz = req.headers.authorization;
    if (authz?.startsWith("Bearer ")) {
      token = authz.slice(7);
      kind = "mobile";
    } else {
      kind = isAdminRoute ? "admin" : "web";
      token = req.cookies[COOKIE[kind]];
    }
    if (token) req.auth = await loadSession(app, token, kind);
  });

  async function loadSession(app: FastifyInstance, token: string, kind: SessionKind): Promise<AuthContext | null> {
    const now = new Date();
    const session = await app.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        user: { include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } },
      },
    });
    if (!session || session.kind !== kind || session.revokedAt || session.expiresAt <= now) return null;
    if (session.idleExpiresAt && session.idleExpiresAt <= now) return null;
    if (session.user.status !== "active") return null;

    const idleMs = LIFETIME[kind].idleMs;
    // Se renueva como mucho una vez por minuto para no escribir en cada petición.
    if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
      await app.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: now, idleExpiresAt: idleMs ? new Date(now.getTime() + idleMs) : null },
      });
    }
    const roles = session.user.roles.map((r) => r.role.key);
    const permissions = [...new Set(session.user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key)))];
    return {
      sessionId: session.id,
      kind,
      user: { id: session.user.id, email: session.user.email, displayName: session.user.displayName, roles, permissions },
    };
  }

  app.decorate("createSession", async (req: FastifyRequest, reply: FastifyReply, userId: string, kind: SessionKind) => {
    const { token, hash } = newToken();
    const now = Date.now();
    const life = LIFETIME[kind];
    await app.prisma.session.create({
      data: {
        userId,
        kind,
        tokenHash: hash,
        expiresAt: new Date(now + life.absoluteMs),
        idleExpiresAt: life.idleMs ? new Date(now + life.idleMs) : null,
        ip: req.ip,
        userAgent: req.headers["user-agent"]?.slice(0, 500) ?? null,
      },
    });
    if (kind === "mobile") return token;
    reply.setCookie(COOKIE[kind], token, {
      ...cookieBase,
      sameSite: kind === "admin" ? "strict" : "lax",
      maxAge: Math.floor(life.absoluteMs / 1000),
    });
    return null;
  });

  app.decorate("destroySession", async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.auth) {
      await app.prisma.session.update({ where: { id: req.auth.sessionId }, data: { revokedAt: new Date() } });
      if (req.auth.kind !== "mobile") reply.clearCookie(COOKIE[req.auth.kind], { ...cookieBase });
    }
  });
});

declare module "fastify" {
  interface FastifyInstance {
    createSession(req: FastifyRequest, reply: FastifyReply, userId: string, kind: SessionKind): Promise<string | null>;
    destroySession(req: FastifyRequest, reply: FastifyReply): Promise<void>;
  }
}

export function requireUser(req: FastifyRequest): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

/** preHandler para rutas del panel: sesión de administración + permiso concreto. */
export function requirePermission(...permissions: string[]) {
  return async (req: FastifyRequest) => {
    const auth = requireUser(req);
    if (auth.kind !== "admin") throw unauthorized();
    const has = new Set(auth.user.permissions);
    if (!has.has("admin.access") || !permissions.every((p) => has.has(p))) throw forbidden();
  };
}
