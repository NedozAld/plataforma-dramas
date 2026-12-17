// Panel: taxonomía, usuarios, roles, auditoría y configuración.
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { paginationQuery, taxonomyInput, uuid } from "@tramia/contracts";
import type { Prisma } from "@tramia/db";
import { audit } from "../../lib/audit.ts";
import { badRequest, notFound } from "../../lib/errors.ts";
import { skipTake } from "../../lib/pagination.ts";
import { requirePermission } from "../../plugins/auth.ts";

// Esquema de cada clave de `settings` editable desde el panel.
const SETTING_SCHEMAS: Record<string, z.ZodType> = {
  "site.name": z.string().trim().min(1).max(60),
  "playback.qualify_seconds": z.number().int().min(5).max(300),
  "playback.qualify_ratio": z.number().min(0.1).max(1),
  "video.external_hosts": z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Host no válido")).max(100),
  "analytics.timezone": z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("es", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Zona horaria no válida"),
  "maintenance.enabled": z.boolean(),
};

export const systemRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.prisma;

  // ───────── Géneros y categorías ─────────
  for (const kind of ["genres", "categories"] as const) {
    const model = (kind === "genres" ? db.genre : db.category) as unknown as typeof db.genre;
    const entity = kind === "genres" ? "genre" : "category";

    app.get(`/${kind}`, { preHandler: requirePermission("admin.access") }, async () =>
      model.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }));

    app.post(`/${kind}`, { preHandler: requirePermission("taxonomy.manage"), schema: { body: taxonomyInput } }, async (req, reply) =>
      reply.code(201).send(await db.$transaction(async (tx) => {
        const m = (kind === "genres" ? tx.genre : tx.category) as unknown as typeof tx.genre;
        const row = await m.create({ data: { ...req.body, description: req.body.description ?? null } });
        await audit(tx, req, `${entity}.create`, entity, row.id, null, req.body);
        return row;
      })));

    app.put(`/${kind}/:id`, { preHandler: requirePermission("taxonomy.manage"), schema: { params: z.object({ id: z.coerce.number().int() }), body: taxonomyInput } }, async (req) =>
      db.$transaction(async (tx) => {
        const m = (kind === "genres" ? tx.genre : tx.category) as unknown as typeof tx.genre;
        const before = await m.findUnique({ where: { id: req.params.id } });
        if (!before) throw notFound();
        const row = await m.update({ where: { id: req.params.id }, data: { ...req.body, description: req.body.description ?? null } });
        await audit(tx, req, `${entity}.update`, entity, row.id, before, req.body);
        return row;
      }));
  }

  // ───────── Usuarios ─────────

  app.get("/users", {
    preHandler: requirePermission("user.view"),
    schema: { querystring: paginationQuery.extend({ q: z.string().max(100).optional(), role: z.string().max(50).optional() }) },
  }, async (req) => {
    const { q, role, page, pageSize } = req.query;
    const where: Prisma.UserWhereInput = {
      status: { not: "deleted" },
      ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { displayName: { contains: q, mode: "insensitive" } }] } : {}),
      ...(role ? { roles: { some: { role: { key: role } } } } : {}),
    };
    const [total, rows] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({ where, orderBy: { createdAt: "desc" }, include: { roles: { include: { role: true } } }, ...skipTake(page, pageSize) }),
    ]);
    return {
      items: rows.map((u) => ({ id: u.id, email: u.email, displayName: u.displayName, status: u.status, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, roles: u.roles.map((r) => r.role.key) })),
      page, pageSize, total,
    };
  });

  app.get("/users/:id", { preHandler: requirePermission("user.view"), schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const u = await db.user.findUnique({
      where: { id: req.params.id },
      include: {
        roles: { include: { role: true } },
        sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" }, take: 10 },
        _count: { select: { favorites: true, watchHistory: true } },
      },
    });
    if (!u) throw notFound("Usuario");
    const plays = await db.playbackSession.count({ where: { userId: u.id } });
    return {
      id: u.id, email: u.email, displayName: u.displayName, status: u.status, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt,
      roles: u.roles.map((r) => r.role.key),
      sessions: u.sessions.map((s) => ({ id: s.id, kind: s.kind, lastSeenAt: s.lastSeenAt, userAgent: s.userAgent, ip: s.ip })),
      stats: { favorites: u._count.favorites, episodesWatched: u._count.watchHistory, playbacks: plays },
    };
  });

  app.patch("/users/:id", {
    preHandler: requirePermission("user.manage"),
    schema: { params: z.object({ id: uuid }), body: z.object({ status: z.enum(["active", "suspended"]).optional(), displayName: z.string().trim().min(1).max(60).optional(), roles: z.array(z.string().max(50)).max(10).optional() }) },
  }, async (req) =>
    db.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id: req.params.id }, include: { roles: { include: { role: true } } } });
      if (!before || before.status === "deleted") throw notFound("Usuario");
      const isSelf = before.id === req.auth!.user.id;
      if (isSelf && req.body.status === "suspended") throw badRequest("No puedes suspender tu propia cuenta");

      if (req.body.roles) {
        // Asignar super_admin requiere ser super_admin.
        const wantsSuper = req.body.roles.includes("super_admin");
        const hadSuper = before.roles.some((r) => r.role.key === "super_admin");
        if (wantsSuper !== hadSuper && !req.auth!.user.roles.includes("super_admin")) throw badRequest("Solo un super administrador puede cambiar ese rol");
        if (hadSuper && !wantsSuper) {
          const supers = await tx.userRole.count({ where: { role: { key: "super_admin" }, user: { status: "active" } } });
          if (supers <= 1) throw badRequest("No se puede quitar el último super administrador");
        }
        const roles = await tx.role.findMany({ where: { key: { in: req.body.roles } } });
        if (roles.length !== new Set(req.body.roles).size) throw badRequest("Algún rol no existe");
        await tx.userRole.deleteMany({ where: { userId: before.id } });
        await tx.userRole.createMany({ data: roles.map((r) => ({ userId: before.id, roleId: r.id, grantedBy: req.auth!.user.id })) });
      }
      if (req.body.status === "suspended" && before.roles.some((r) => r.role.key === "super_admin")) {
        const supers = await tx.userRole.count({ where: { role: { key: "super_admin" }, user: { status: "active" } } });
        if (supers <= 1) throw badRequest("No se puede suspender el último super administrador");
      }
      const u = await tx.user.update({ where: { id: before.id }, data: { status: req.body.status, displayName: req.body.displayName } });
      // Suspender o cambiar roles cierra sus sesiones.
      if (req.body.status === "suspended" || req.body.roles) {
        await tx.session.updateMany({ where: { userId: u.id, revokedAt: null, ...(isSelf ? { id: { not: req.auth!.sessionId } } : {}) }, data: { revokedAt: new Date() } });
      }
      await audit(tx, req, "user.update", "user", u.id, { status: before.status, roles: before.roles.map((r) => r.role.key) }, req.body);
      return { ok: true };
    }));

  // ───────── Roles ─────────

  app.get("/roles", { preHandler: requirePermission("admin.access") }, async () => {
    const [roles, permissions] = await Promise.all([
      db.role.findMany({ orderBy: { id: "asc" }, include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } }),
      db.permission.findMany({ orderBy: [{ module: "asc" }, { key: "asc" }] }),
    ]);
    return {
      roles: roles.map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, isSystem: r.isSystem, users: r._count.users, permissions: r.permissions.map((p) => p.permission.key) })),
      permissions: permissions.map((p) => ({ key: p.key, module: p.module, description: p.description })),
    };
  });

  app.post("/roles", {
    preHandler: requirePermission("role.manage"),
    schema: { body: z.object({ key: z.string().regex(/^[a-z][a-z0-9_]*$/).max(50), name: z.string().trim().min(1).max(80), description: z.string().max(500).nullish(), permissions: z.array(z.string()).max(100) }) },
  }, async (req, reply) =>
    reply.code(201).send(await db.$transaction(async (tx) => {
      const perms = await tx.permission.findMany({ where: { key: { in: req.body.permissions } } });
      const role = await tx.role.create({ data: { key: req.body.key, name: req.body.name, description: req.body.description ?? null } });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
      await audit(tx, req, "role.create", "role", role.id, null, req.body);
      return role;
    })));

  app.put("/roles/:id", {
    preHandler: requirePermission("role.manage"),
    schema: { params: z.object({ id: z.coerce.number().int() }), body: z.object({ name: z.string().trim().min(1).max(80), description: z.string().max(500).nullish(), permissions: z.array(z.string()).max(100) }) },
  }, async (req) =>
    db.$transaction(async (tx) => {
      const role = await tx.role.findUnique({ where: { id: req.params.id }, include: { permissions: { include: { permission: true } } } });
      if (!role) throw notFound("Rol");
      // Los roles del sistema se definen en el seed para que el super_admin nunca pierda permisos.
      if (role.isSystem) throw badRequest("Los roles del sistema no se editan; crea un rol nuevo");
      const perms = await tx.permission.findMany({ where: { key: { in: req.body.permissions } } });
      await tx.role.update({ where: { id: role.id }, data: { name: req.body.name, description: req.body.description ?? null } });
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
      await audit(tx, req, "role.update", "role", role.id, role.permissions.map((p) => p.permission.key), req.body);
      return { ok: true };
    }));

  // ───────── Auditoría ─────────

  app.get("/audit", {
    preHandler: requirePermission("audit.view"),
    schema: { querystring: paginationQuery.extend({ action: z.string().max(80).optional(), entityType: z.string().max(40).optional(), actorUserId: uuid.optional() }) },
  }, async (req) => {
    const { action, entityType, actorUserId, page, pageSize } = req.query;
    const where: Prisma.AdminAuditLogWhereInput = {
      ...(action ? { action: { startsWith: action } } : {}),
      ...(entityType ? { entityType } : {}),
      ...(actorUserId ? { actorUserId } : {}),
    };
    const [total, rows] = await Promise.all([
      db.adminAuditLog.count({ where }),
      db.adminAuditLog.findMany({ where, orderBy: { occurredAt: "desc" }, include: { actor: { select: { email: true, displayName: true } } }, ...skipTake(page, pageSize) }),
    ]);
    return { items: rows.map((r) => ({ ...r, id: r.id.toString() })), page, pageSize, total };
  });

  // ───────── Configuración ─────────

  app.get("/settings", { preHandler: requirePermission("admin.access") }, async () =>
    db.setting.findMany({ where: { key: { in: Object.keys(SETTING_SCHEMAS) } }, orderBy: { key: "asc" } }));

  app.put("/settings/:key", {
    preHandler: requirePermission("settings.update"),
    schema: { params: z.object({ key: z.string().max(100) }), body: z.object({ value: z.unknown() }) },
  }, async (req) => {
    const schema = SETTING_SCHEMAS[req.params.key];
    if (!schema) throw notFound("Ajuste");
    const parsed = schema.safeParse(req.body.value);
    if (!parsed.success) throw badRequest("Valor no válido", z.prettifyError(parsed.error));
    return db.$transaction(async (tx) => {
      const before = await tx.setting.findUnique({ where: { key: req.params.key } });
      const row = await tx.setting.upsert({
        where: { key: req.params.key },
        create: { key: req.params.key, value: parsed.data as Prisma.InputJsonValue, updatedById: req.auth!.user.id },
        update: { value: parsed.data as Prisma.InputJsonValue, updatedById: req.auth!.user.id },
      });
      await audit(tx, req, "settings.update", "setting", req.params.key, before?.value, parsed.data);
      return row;
    });
  });
};
