export const APP_NAME = "Hestia";
export const REACTIONS = ["❤️", "😂", "😮", "👏", "😢"] as const;
export const MAX_PHOTOS_PER_POST = 30;
/** Per person, over any 24 hours. Room for a big event, but not for someone's whole camera roll. */
export const MAX_PHOTOS_PER_DAY = 100;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ORIGINAL_BYTES = 30 * 1024 * 1024;

export type Me = { id: string; name: string; email: string; role: "admin" | "member" };

/** `avatar` is the version of their picture, or null if they have none. */
export type Person = { id: string; name: string; avatar: number | null };

/** email, joined and active are only sent to admins. */
export type Member = Person & {
  role: "admin" | "member";
  email?: string;
  joined?: boolean;
  active?: boolean;
};

export type SignInLink = { link: string; code: string; emailed: boolean };

export type Engagement = {
  id: string;
  reactions: Record<string, number>;
  myReaction: string | null;
  commentCount: number;
};

/** `width` and `height` are the resized copy's. `original` says whether a full-quality copy can be downloaded. */
export type Photo = Engagement & { width: number; height: number; takenAt: number | null; original: boolean };

/** A post's own reactions and comments are used only when it has no photos. */
export type Post = Engagement & {
  caption: string;
  publishedAt: number;
  author: Person;
  album: { id: string; title: string } | null;
  photos: Photo[];
  /** The newest few on the post or any of its photos, oldest first. */
  latestComments: (Comment & { photoId: string | null })[];
};

export type PostPage = { posts: Post[]; nextCursor: string | null };

/** `publicKey` is what browsers need to subscribe. The rest is what the person wants to hear about. */
export type NotificationSettings = { publicKey: string; posts: boolean; comments: boolean };

export type Comment = {
  id: string;
  body: string;
  createdAt: number;
  author: Person;
};

export type Album = {
  id: string;
  title: string;
  userId: string;
  photoCount: number;
  coverPhotoId: string | null;
};

export type NewPhoto = { width: number; height: number; takenAt: number | null };

export const DETAIL_FIELDS = { hometown: "Hometown", birthday: "Birthday", work: "Work or school", pets: "Pets", quote: "Favorite quote" } as const;
export const INTEREST_FIELDS = { general: "General", music: "Music", movies: "Movies", tv: "TV", books: "Books", food: "Food", heroes: "Heroes" } as const;
export const FONTS = ["Arial", "Verdana", "Georgia", "Times New Roman", "Courier New", "Comic Sans MS"] as const;
export const PATTERNS = ["none", "stripes", "dots", "grid", "checks"] as const;
export const TOP_LIMIT = 8;

/** Text color isn't an option: it is worked out from these so it always stays readable. */
export type Theme = {
  background: string;
  box: string;
  bar: string;
  pattern: (typeof PATTERNS)[number];
  font: (typeof FONTS)[number];
  imageFit: "tile" | "cover";
  sidebar: "left" | "right";
};

export const DEFAULT_THEME: Theme = {
  background: "#e9ebee",
  box: "#ffffff",
  bar: "#23272e",
  pattern: "none",
  font: "Arial",
  imageFit: "tile",
  sidebar: "left",
};

export type ProfileData = {
  headline: string;
  mood: string;
  song: string;
  songUrl: string;
  about: string;
  details: Partial<Record<keyof typeof DETAIL_FIELDS, string>>;
  interests: Partial<Record<keyof typeof INTEREST_FIELDS, string>>;
  theme: Theme;
};

export type Profile = Person & ProfileData & { background: number | null; top: Person[] };
/** What the owner sends when saving. `top` is user ids in order. */
export type ProfileUpdate = ProfileData & { top: string[] };
