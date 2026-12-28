import { createContext, useContext, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { APP_NAME, type Me } from "../shared/types";
import { ApiError, SIGNED_OUT, api, messageOf } from "./api";
import { AlbumPage, AlbumsPage } from "./pages/Albums";
import { EditProfilePage } from "./pages/EditProfile";
import { FamilyPage } from "./pages/Family";
import { FeedPage } from "./pages/Feed";
import { PhotoPage } from "./pages/Photo";
import { PostPage } from "./pages/Post";
import { ProfilePage } from "./pages/Profile";
import { SharePage } from "./pages/Share";
import { SignInPage, WelcomePage } from "./pages/SignIn";
import { ErrorNote, Loading } from "./ui";

const MeContext = createContext<{ me: Me; setMe: (me: Me) => void } | null>(null);
export const useMe = () => useContext(MeContext)!;

export function App() {
  // undefined: still checking. null: signed out.
  const [me, setMe] = useState<Me | null>();
  const [error, setError] = useState<string>();
  const { pathname } = useLocation();

  const load = () => {
    setError(undefined);
    api<Me>("GET", "/me").then(setMe, (e) => (e instanceof ApiError && e.status === 401 ? setMe(null) : setError(messageOf(e))));
  };
  useEffect(() => {
    load();
    const signedOut = () => setMe(null);
    window.addEventListener(SIGNED_OUT, signedOut);
    return () => window.removeEventListener(SIGNED_OUT, signedOut);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0); // braces matter: newer browsers return a promise, which React would treat as cleanup
  }, [pathname]);

  if (pathname === "/welcome") return <WelcomePage onSignedIn={load} />;
  if (error) {
    return (
      <main className="narrow">
        <ErrorNote message={error} retry={load} />
      </main>
    );
  }
  if (me === undefined) return <Loading />;
  if (me === null) return <SignInPage onSignedIn={load} />;

  return (
    <MeContext value={{ me, setMe }}>
      <header className="top">
        <NavLink to="/" className="brand">
          {APP_NAME}
        </NavLink>
        <nav>
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/albums">Albums</NavLink>
          <NavLink to="/family">Family</NavLink>
          <NavLink to={`/profile/${me.id}`}>Profile</NavLink>
          <NavLink to="/share" className="share">
            Post
          </NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<FeedPage />} />
          <Route path="/albums" element={<AlbumsPage />} />
          <Route path="/albums/:id" element={<AlbumPage />} />
          <Route path="/family" element={<FamilyPage />} />
          <Route path="/share" element={<SharePage />} />
          <Route path="/post/:id" element={<PostPage />} />
          <Route path="/profile/edit" element={<EditProfilePage />} />
          <Route path="/profile/:id" element={<ProfilePage />} />
          <Route path="/photo/:id" element={<PhotoPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </MeContext>
  );
}
