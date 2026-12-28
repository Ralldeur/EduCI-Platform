import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { encode, type JWT } from "next-auth/jwt";
import { authOptions, requireAdmin, rolesFromAccessToken } from "./auth";

process.env.NEXTAUTH_SECRET = "secret-de-test";

const MINUTE = 60_000;

function accessToken(roles: string[]): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part({ name: "Élève", realm_access: { roles } })}.signature`;
}

function session(overrides: Partial<JWT>): JWT {
  return {
    id: "u1",
    roles: ["ROLE_ADMIN"],
    gradeLevel: null,
    serie: null,
    firstName: null,
    accessToken: accessToken(["ROLE_ADMIN"]),
    refreshToken: "r1",
    accessTokenExpires: Date.now() + 10 * MINUTE,
    ...overrides,
  };
}

/** Requête portant le vrai cookie de session chiffré de NextAuth. */
async function request(token?: JWT): Promise<NextRequest> {
  const headers = new Headers();
  if (token) {
    const value = await encode({ token, secret: process.env.NEXTAUTH_SECRET! });
    headers.set("cookie", `next-auth.session-token=${value}`);
  }
  return new NextRequest("http://localhost:3000/api/admin/users", { headers });
}

const runJwt = (token: JWT) =>
  authOptions.callbacks!.jwt!({ token, account: null } as unknown as Parameters<
    NonNullable<NonNullable<typeof authOptions.callbacks>["jwt"]>
  >[0]) as Promise<JWT>;

test("requireAdmin accepte un admin dont le token est valide", async () => {
  const token = session({});
  assert.deepEqual(await requireAdmin(await request(token)), { accessToken: token.accessToken });
});

test("requireAdmin ignore les rôles périmés du cookie", async () => {
  const token = session({ accessToken: accessToken(["ROLE_STUDENT"]) });
  const result = await requireAdmin(await request(token));
  assert.equal("status" in result && result.status, 403);
});

test("requireAdmin refuse une session absente, expirée ou en erreur", async () => {
  for (const token of [
    undefined,
    session({ accessTokenExpires: Date.now() - MINUTE }),
    session({ error: "RefreshAccessTokenError" }),
    session({ accessToken: undefined }),
  ]) {
    const result = await requireAdmin(await request(token));
    assert.equal("status" in result && result.status, 401);
  }
});

test("le renouvellement du token met à jour les rôles", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ access_token: accessToken(["ROLE_STUDENT"]), expires_in: 900 })
  );
  // 80 s restantes : la prochaine relecture (60 s) arriverait trop tard.
  const token = await runJwt(session({ accessTokenExpires: Date.now() + 80_000 }));
  assert.deepEqual(token.roles, ["ROLE_STUDENT"]);
  assert.equal(token.error, undefined);
});

test("un token encore valide n'est pas renouvelé", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  await runJwt(session({ accessTokenExpires: Date.now() + 5 * MINUTE }));
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("un access_token illisible ne donne aucun rôle", () => {
  for (const value of [undefined, "", "abc", "a.b.c", "a.bnVsbA.c"]) {
    assert.deepEqual(rolesFromAccessToken(value), []);
  }
});
