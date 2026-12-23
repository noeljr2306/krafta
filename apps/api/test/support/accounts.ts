import type { Role } from "@prisma/client";
import request, { type Response } from "supertest";

import { PrismaService } from "../../src/prisma/prisma.service.js";
import type { TestApp } from "./test-app.js";

export const PASSWORD = "correct horse";

let clients = 0;

/** Posts to an auth route from a new client address, so that tests do not share IP rate limits. */
export async function postAuth(test: TestApp, action: string, body: object, ip?: string): Promise<Response> {
  clients += 1;
  return request(test.app.getHttpServer())
    .post(`/v1/auth/${action}`)
    .set("X-Forwarded-For", ip ?? `10.0.${clients >> 8}.${clients & 255}`)
    .send(body);
}

export interface SignedIn {
  userId: string;
  accessToken: string;
  refreshToken: string;
}

/** Signs up through the API. `role` is then set in the database, because admins cannot sign up. */
export async function signUp(test: TestApp, email: string, role: Role = "CUSTOMER"): Promise<SignedIn> {
  const signupRole = role === "ADMIN" ? "CUSTOMER" : role;
  const res = await postAuth(test, "signup", { email, password: PASSWORD, name: "Test User", role: signupRole });
  if (res.status !== 201) throw new Error(`Signup failed: ${res.text}`);
  const { user, accessToken, refreshToken } = res.body as SignedIn & { user: { id: string } };
  if (role !== "ADMIN") return { userId: user.id, accessToken, refreshToken };

  await test.app.get(PrismaService).user.update({ where: { id: user.id }, data: { role } });
  const login = await postAuth(test, "login", { email, password: PASSWORD });
  return { userId: user.id, ...(login.body as Omit<SignedIn, "userId">) };
}
