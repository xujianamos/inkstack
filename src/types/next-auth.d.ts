import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

type SessionUser = {
  id: string;
  role: Role;
} & NonNullable<DefaultSession["user"]>;

declare module "next-auth" {
  interface Session {
    user: SessionUser;
  }

  interface User {
    role: Role;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
  }
}

declare module "next-auth/adapters" {
  interface AdapterUser {
    role: Role;
  }
}

declare module "@auth/core/types" {
  interface Session {
    user: SessionUser;
  }

  interface User {
    role: Role;
  }
}

declare module "@auth/core/adapters" {
  interface AdapterUser {
    role: Role;
  }
}
