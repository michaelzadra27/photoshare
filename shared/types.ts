export const APP_NAME = "Photoshare";
export const REACTIONS = ["❤️", "😂", "😮", "👏", "😢"] as const;
export const MAX_PHOTOS_PER_POST = 30;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type Me = { id: string; name: string; email: string; role: "admin" | "member" };

/** email, joined and active are only sent to admins. */
export type Member = {
  id: string;
  name: string;
  role: "admin" | "member";
  email?: string;
  joined?: boolean;
  active?: boolean;
};

export type SignInLink = { link: string; code: string; emailed: boolean };

export type Photo = {
  id: string;
  width: number;
  height: number;
  takenAt: number | null;
  reactions: Record<string, number>;
  myReaction: string | null;
  commentCount: number;
};

export type Post = {
  id: string;
  caption: string;
  publishedAt: number;
  author: { id: string; name: string };
  album: { id: string; title: string } | null;
  photos: Photo[];
};

export type PostPage = { posts: Post[]; nextCursor: string | null };

export type Comment = {
  id: string;
  body: string;
  createdAt: number;
  author: { id: string; name: string };
};

export type Album = {
  id: string;
  title: string;
  userId: string;
  photoCount: number;
  coverPhotoId: string | null;
};

export type NewPhoto = { width: number; height: number; takenAt: number | null };
