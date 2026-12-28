import { Link, useParams } from "react-router-dom";
import { type Album, DETAIL_FIELDS, INTEREST_FIELDS, type Profile } from "../../shared/types";
import { photoUrl, profileImageUrl, useLoad } from "../api";
import { useMe } from "../App";
import { Comments } from "../Comments";
import { themeStyle } from "../theme";
import { Avatar, ErrorNote, Loading, plural } from "../ui";
import { PostList } from "./Feed";

export function ProfilePage() {
  const id = useParams().id!;
  const { me } = useMe();
  const { data: profile, error, reload } = useLoad<Profile>(`/profiles/${id}`);
  const albums = useLoad<Album[]>("/albums");
  if (!profile) return error ? <ErrorNote message={error} retry={reload} /> : <Loading />;
  const { theme } = profile;
  const mine = id === me.id;
  const theirAlbums = albums.data?.filter((a) => a.userId === id) ?? [];
  const background = profile.background ? profileImageUrl(id, "background", profile.background) : undefined;

  return (
    <div className="profile" style={themeStyle(theme, background)}>
      <div className={`columns sidebar-${theme.sidebar}`}>
        <div className="side">
          <section className="box identity">
            <h1>{profile.name}</h1>
            <Avatar person={profile} large />
            {profile.headline && <p className="headline">“{profile.headline}”</p>}
            {profile.mood && (
              <p>
                <strong>Mood:</strong> {profile.mood}
              </p>
            )}
            {profile.song && (
              <p>
                <strong>Song:</strong>{" "}
                {profile.songUrl ? (
                  <a href={profile.songUrl} target="_blank" rel="noopener noreferrer">
                    {profile.song}
                  </a>
                ) : (
                  profile.song
                )}
              </p>
            )}
            {mine && (
              <Link to="/profile/edit" className="button">
                Edit profile
              </Link>
            )}
          </section>
          <FactTable title="Details" labels={DETAIL_FIELDS} values={profile.details} />
          <FactTable title="Interests" labels={INTEREST_FIELDS} values={profile.interests} />
        </div>

        <div className="main-col">
          {(profile.about || mine) && (
            <section className="box">
              <h2>About me</h2>
              <p className="prose">{profile.about || "Nothing here yet. Choose Edit profile to add something."}</p>
            </section>
          )}
          {profile.top.length > 0 && (
            <section className="box">
              <h2>{profile.name}'s Top {profile.top.length}</h2>
              <ul className="top-people">
                {profile.top.map((p) => (
                  <li key={p.id}>
                    <Link to={`/profile/${p.id}`}>
                      {p.name}
                      <Avatar person={p} large plain />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {theirAlbums.length > 0 && (
            <section className="box">
              <h2>Albums</h2>
              <AlbumGrid albums={theirAlbums} />
            </section>
          )}
          <section className="box">
            <h2>Comments</h2>
            <Comments key={id} path={`/profiles/${id}`} ownerId={id} formFirst />
          </section>
          <h2 className="bar">Posts</h2>
          <PostList key={id} author={id} empty={<p>{mine ? "You haven't" : `${profile.name} hasn't`} posted anything yet.</p>} />
        </div>
      </div>
    </div>
  );
}

export function AlbumGrid({ albums }: { albums: Album[] }) {
  return (
    <ul className="albums">
      {albums.map((album) => (
        <li key={album.id}>
          <Link to={`/albums/${album.id}`}>
            {album.coverPhotoId ? <img src={photoUrl(album.coverPhotoId, "thumb")} alt="" loading="lazy" /> : <span className="no-cover" />}
            <strong>{album.title}</strong>
            <span className="muted">{plural(album.photoCount, "photo")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function FactTable<K extends string>({ title, labels, values }: { title: string; labels: Record<K, string>; values: Partial<Record<K, string>> }) {
  const filled = (Object.keys(labels) as K[]).filter((key) => values[key]);
  if (!filled.length) return null;
  return (
    <section className="box">
      <h2>{title}</h2>
      <table className="facts">
        <tbody>
          {filled.map((key) => (
            <tr key={key}>
              <th scope="row">{labels[key]}</th>
              <td>{values[key]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
