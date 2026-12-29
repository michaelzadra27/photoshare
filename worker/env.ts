export type Env = {
  DB: D1Database;
  PHOTOS: R2Bucket;
  EMAIL_FROM: string;
  RESEND_API_KEY?: string;
  EMAIL_TO_CONSOLE?: string;
};

export type User = { id: string; email: string; name: string; role: "admin" | "member" };

export type App = { Bindings: Env; Variables: { user: User; sessionHash: string } };
