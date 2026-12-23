import { env } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
} from "../../lib/tokens.js";
import { publicUserSelect, toPublicUser } from "../../utils/public-user.js";

const REFRESH_TTL_MS = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

function refreshExpiryDate() {
  return new Date(Date.now() + REFRESH_TTL_MS);
}

async function issueSession(user) {
  const refreshToken = generateRefreshToken();

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshExpiryDate(),
    },
  });

  const accessToken = await signAccessToken(user);

  return { accessToken, refreshToken };
}

async function revokeAllUserTokens(userId) {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function register(input) {
  const passwordHashed = await hashPassword(input.password);

  try {
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHashed,
        gender: input.gender ?? null,
        birthday: input.birthday
          ? new Date(`${input.birthday}T00:00:00.000Z`)
          : null,
        phone: input.phone ?? null,
        cpf: input.cpf ?? null,
      },
      select: publicUserSelect,
    });

    const session = await issueSession(user);

    return { user: toPublicUser(user), ...session };
  } catch (err) {
    if (err?.code === "P2002") {
      throw new HttpError(409, "Email já está em uso");
    }
    throw err;
  }
}

export async function login(email, password) {
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    throw new HttpError(401, "Email ou senha inválidos");
  }

  const valid = await verifyPassword(user.passwordHashed, password);

  if (!valid) {
    throw new HttpError(401, "Email ou senha inválidos");
  }

  const session = await issueSession(user);

  return { user: toPublicUser(user), ...session };
}

export async function rotateRefreshToken(rawToken) {
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(rawToken) },
    include: { user: true },
  });

  if (!existing) {
    throw new HttpError(401, "Token de atualização inválido");
  }

  if (existing.revokedAt) {
    await revokeAllUserTokens(existing.userId);
    throw new HttpError(401, "Token de atualização inválido");
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(401, "Token de atualização inválido");
  }

  const newRawToken = generateRefreshToken();
  const rotated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (claimed.count === 0) {
      return false;
    }

    await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        tokenHash: hashRefreshToken(newRawToken),
        expiresAt: refreshExpiryDate(),
      },
    });

    return true;
  });

  if (!rotated) {
    await revokeAllUserTokens(existing.userId);
    throw new HttpError(401, "Token de atualização inválido");
  }

  const accessToken = await signAccessToken(existing.user);

  return {
    user: toPublicUser(existing.user),
    accessToken,
    refreshToken: newRawToken,
  };
}

export async function logout(rawToken) {
  if (!rawToken) return;

  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getUserById(id) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: publicUserSelect,
  });

  if (!user) {
    throw new HttpError(401, "Não autorizado");
  }

  return toPublicUser(user);
}
