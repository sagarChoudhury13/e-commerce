"use server"

import { cookies, headers } from "next/headers";

export async function setAuthCookie(token: string) {
  const cookieStore = await cookies();
  const proto = (await headers()).get("x-forwarded-proto");

  cookieStore.set("token", token, {
    httpOnly: true, // Prevents JavaScript from reading it (security best practice)
    // Secure only on HTTPS origins: deriving it from NODE_ENV breaks
    // plain-HTTP production origins, where browsers reject the cookie.
    secure: proto ? proto === "https" : process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // Expires in 1 week
  });
}

export async function removeAuthCookie() {
  const cookieStore = await cookies();
  cookieStore.delete("token");
}