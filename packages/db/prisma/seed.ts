// Seed idempotente: se puede ejecutar varias veces sin duplicar nada.
// Crea el catálogo del sistema y el primer super_admin desde variables de entorno.
// Nunca cambia la contraseña de un administrador que ya existe.

import path from "node:path";
import { config as loadEnv } from "dotenv";
import argon2 from "argon2";
import { createPrismaClient } from "../src/client.ts";
import { AD_PLACEMENTS, CATEGORIES, GENRES, LOCAL_STORAGE, PERMISSIONS, ROLES, SETTINGS } from "./seed-data.ts";

loadEnv({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const prisma = createPrismaClient({ statementTimeoutMs: 60_000 });

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Falta la variable de entorno ${name} (ver .env.example).`);
  return value;
}

async function seedAccess() {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { key },
      create: { key, module: key.split(".")[0]!, description },
      update: { module: key.split(".")[0]!, description },
    });
  }
  const permissionIds = new Map(
    (await prisma.permission.findMany({ select: { id: true, key: true } })).map((p) => [p.key, p.id]),
  );

  for (const role of ROLES) {
    const saved = await prisma.role.upsert({
      where: { key: role.key },
      create: { key: role.key, name: role.name, description: role.description, isSystem: true },
      update: { name: role.name, description: role.description, isSystem: true },
    });
    // Los roles del sistema reciben exactamente sus permisos de seed-data.ts.
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId: saved.id } }),
      prisma.rolePermission.createMany({
        data: role.permissions.map((key) => {
          const permissionId = permissionIds.get(key);
          if (permissionId === undefined) throw new Error(`Permiso desconocido en ${role.key}: ${key}`);
          return { roleId: saved.id, permissionId };
        }),
      }),
    ]);
  }
}

async function seedTaxonomy() {
  for (const [i, [slug, name]] of GENRES.entries()) {
    await prisma.genre.upsert({ where: { slug }, create: { slug, name, sortOrder: i }, update: {} });
  }
  for (const [i, [slug, name]] of CATEGORIES.entries()) {
    await prisma.category.upsert({ where: { slug }, create: { slug, name, sortOrder: i }, update: {} });
  }
}

async function seedAds() {
  for (const p of AD_PLACEMENTS) {
    await prisma.adPlacement.upsert({
      where: { key: p.key },
      create: { ...p, isActive: false },
      // Solo se sincroniza lo que define el código; el estado activo lo decide el panel.
      update: { name: p.name, kind: p.kind, allowedFormats: p.allowedFormats, description: p.description },
    });
  }
  // Fila única con la publicidad desactivada; si ya existe, no se toca.
  await prisma.adSetting.upsert({ where: { id: 1 }, create: { id: 1, adsEnabled: false }, update: {} });
}

async function seedSystem() {
  const existingDefault = await prisma.storageProvider.findFirst({ where: { isDefault: true } });
  await prisma.storageProvider.upsert({
    where: { key: LOCAL_STORAGE.key },
    create: { ...LOCAL_STORAGE, isDefault: !existingDefault },
    update: { kind: LOCAL_STORAGE.kind, endpoint: LOCAL_STORAGE.endpoint, region: LOCAL_STORAGE.region, bucket: LOCAL_STORAGE.bucket, publicBaseUrl: LOCAL_STORAGE.publicBaseUrl },
  });
  for (const s of SETTINGS) {
    await prisma.setting.upsert({
      where: { key: s.key },
      create: { key: s.key, value: s.value as never, isPublic: s.isPublic, description: s.description },
      update: {},
    });
  }
}

async function seedSuperAdmin() {
  const email = requiredEnv("SEED_ADMIN_EMAIL").toLowerCase();
  const password = requiredEnv("SEED_ADMIN_PASSWORD");
  const displayName = process.env.SEED_ADMIN_NAME?.trim() || "Administrador";
  if (password.length < 12) throw new Error("SEED_ADMIN_PASSWORD debe tener al menos 12 caracteres.");

  const role = await prisma.role.findUniqueOrThrow({ where: { key: "super_admin" } });
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        displayName,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        status: "active",
        emailVerifiedAt: new Date(),
      },
    });
    console.log(`Super administrador creado: ${email}`);
  } else {
    console.log(`El usuario ${email} ya existe: no se cambia su contraseña.`);
  }
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId: role.id } },
    create: { userId: user.id, roleId: role.id },
    update: {},
  });
}

async function main() {
  await seedAccess();
  await seedTaxonomy();
  await seedAds();
  await seedSystem();
  await seedSuperAdmin();
  console.log("Seed completado.");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
