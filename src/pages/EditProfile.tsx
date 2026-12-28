import { type FormEvent, type ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  DETAIL_FIELDS,
  FONTS,
  INTEREST_FIELDS,
  type Me,
  type Member,
  PATTERNS,
  type Person,
  type Profile,
  type ProfileUpdate,
  type Theme,
  TOP_LIMIT,
} from "../../shared/types";
import { api, profileImageUrl, useLoad } from "../api";
import { useMe } from "../App";
import { resizePicture } from "../images";
import { PRESETS, themeStyle } from "../theme";
import { Avatar, ErrorNote, Loading, useAction } from "../ui";

export function EditProfilePage() {
  const { me } = useMe();
  const { data, error, reload } = useLoad<Profile>(`/profiles/${me.id}`);
  if (!data) return error ? <ErrorNote message={error} retry={reload} /> : <Loading />;
  return <Editor initial={data} />;
}

function Editor({ initial }: { initial: Profile }) {
  const { me, setMe } = useMe();
  const navigate = useNavigate();
  const [p, setP] = useState(initial);
  const { busy, error, run } = useAction();
  const set = (changes: Partial<Profile>) => setP((old) => ({ ...old, ...changes }));
  const setTheme = (changes: Partial<Theme>) => setP((old) => ({ ...old, theme: { ...old.theme, ...changes } }));

  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const { headline, mood, song, songUrl, about, details, interests, theme } = p;
      await api("PUT", "/profiles/me", {
        headline, mood, song, songUrl, about, details, interests, theme,
        top: p.top.map((x) => x.id),
      } satisfies ProfileUpdate);
      if (p.name.trim() !== me.name) setMe(await api<Me>("PATCH", "/me", { name: p.name }));
      navigate(`/profile/${me.id}`);
    });
  };

  return (
    <form className="edit-profile" onSubmit={save}>
      <h1>Edit profile</h1>

      <Section title="The basics">
        <label>
          Name
          <input required maxLength={60} value={p.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <PictureField image="avatar" label="Profile picture" version={p.avatar} onChange={(avatar) => set({ avatar })}>
          <Avatar person={p} large plain />
        </PictureField>
        <label>
          Headline
          <input maxLength={120} value={p.headline} onChange={(e) => set({ headline: e.target.value })} />
        </label>
        <label>
          Mood
          <input maxLength={60} value={p.mood} onChange={(e) => set({ mood: e.target.value })} />
        </label>
        <label>
          Song
          <input maxLength={120} placeholder="Artist and title" value={p.song} onChange={(e) => set({ song: e.target.value })} />
        </label>
        <label>
          Link to the song (optional)
          <input type="url" maxLength={500} placeholder="https://" value={p.songUrl} onChange={(e) => set({ songUrl: e.target.value })} />
        </label>
        <label>
          About me
          <textarea rows={6} maxLength={5000} value={p.about} onChange={(e) => set({ about: e.target.value })} />
        </label>
      </Section>

      <Section title="Colors and background">
        <div className="presets" role="group" aria-label="Ready-made looks">
          {Object.entries(PRESETS).map(([name, preset]) => (
            <button key={name} type="button" className="plain" onClick={() => setTheme(preset)}>
              <span className="swatch" aria-hidden style={{ background: `linear-gradient(90deg, ${preset.background} 33%, ${preset.box} 33% 66%, ${preset.bar} 66%)` }} />
              {name}
            </button>
          ))}
        </div>
        <div className="fields">
          <ColorField label="Background" value={p.theme.background} onChange={(background) => setTheme({ background })} />
          <ColorField label="Boxes" value={p.theme.box} onChange={(box) => setTheme({ box })} />
          <ColorField label="Title bars" value={p.theme.bar} onChange={(bar) => setTheme({ bar })} />
        </div>
        <div className="fields">
          <Choice label="Pattern" value={p.theme.pattern} options={PATTERNS} onChange={(pattern) => setTheme({ pattern })} />
          <Choice label="Font" value={p.theme.font} options={FONTS} onChange={(font) => setTheme({ font })} />
          <Choice label="Side column" value={p.theme.sidebar} options={["left", "right"]} onChange={(sidebar) => setTheme({ sidebar })} />
        </div>
        <PictureField image="background" label="Background picture" version={p.background} onChange={(background) => set({ background })}>
          {null}
        </PictureField>
        {p.background && (
          <>
            <p className="muted">The picture is used instead of the pattern.</p>
            <Choice label="Show the picture" value={p.theme.imageFit} options={["tile", "cover"]} onChange={(imageFit) => setTheme({ imageFit })} />
          </>
        )}
        <p>
          <strong>Preview</strong>
        </p>
        <div className="preview" style={themeStyle(p.theme, p.background ? profileImageUrl(me.id, "background", p.background) : undefined)}>
          <section className="box">
            <h2>{p.name || "Your name"}</h2>
            <p>{p.headline || "This is how your page will look."}</p>
          </section>
        </div>
      </Section>

      <Section title="Details">
        <TextFields labels={DETAIL_FIELDS} values={p.details} onChange={(details) => set({ details })} />
      </Section>
      <Section title="Interests">
        <TextFields labels={INTEREST_FIELDS} values={p.interests} onChange={(interests) => set({ interests })} />
      </Section>
      <Section title={`Top ${TOP_LIMIT}`}>
        <TopPicker top={p.top} onChange={(top) => set({ top })} />
      </Section>

      <div className="save-bar">
        <ErrorNote message={error} />
        <div className="buttons">
          <button disabled={busy}>Save profile</button>
          <Link to={`/profile/${me.id}`} className="button plain">
            Cancel
          </Link>
        </div>
      </div>
    </form>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="box">
    <h2>{title}</h2>
    {children}
  </section>
);

const ColorField = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <label>
    {label}
    <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o[0].toUpperCase() + o.slice(1)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextFields<K extends string>(props: {
  labels: Record<K, string>;
  values: Partial<Record<K, string>>;
  onChange: (values: Partial<Record<K, string>>) => void;
}) {
  return (Object.keys(props.labels) as K[]).map((key) => (
    <label key={key}>
      {props.labels[key]}
      <input maxLength={500} value={props.values[key] ?? ""} onChange={(e) => props.onChange({ ...props.values, [key]: e.target.value })} />
    </label>
  ));
}

/** Pictures save as soon as they're chosen, separately from the rest of the form. */
function PictureField(props: {
  image: "avatar" | "background";
  label: string;
  version: number | null;
  onChange: (version: number | null) => void;
  children: ReactNode;
}) {
  const { busy, error, run } = useAction();
  const upload = (file: File) =>
    run(async () => {
      const blob = await resizePicture(file, props.image === "avatar" ? 640 : 1920);
      props.onChange((await api<{ version: number }>("PUT", `/profiles/me/${props.image}`, blob)).version);
    });
  return (
    <div className="picture-field">
      {props.children}
      <label>
        {props.label}
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) upload(file);
          }}
        />
        <span className="muted" role="status">
          {busy ? "Saving…" : "Saves as soon as you choose it."}
        </span>
      </label>
      {props.version && (
        <button
          type="button"
          className="plain"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api("DELETE", `/profiles/me/${props.image}`);
              props.onChange(null);
            })
          }
        >
          Remove picture
        </button>
      )}
      <ErrorNote message={error} />
    </div>
  );
}

function TopPicker({ top, onChange }: { top: Person[]; onChange: (top: Person[]) => void }) {
  const { me } = useMe();
  const { data, error, reload } = useLoad<Member[]>("/members");
  const available = data?.filter((m) => m.active !== false && m.id !== me.id && !top.some((t) => t.id === m.id)) ?? [];
  return (
    <>
      <ol className="top-edit">
        {top.map((person, i) => (
          <li key={person.id}>
            <Avatar person={person} plain />
            <span>{person.name}</span>
            <button
              type="button"
              className="plain"
              disabled={i === 0}
              aria-label={`Move ${person.name} up`}
              onClick={() => onChange([...top.slice(0, i - 1), person, top[i - 1], ...top.slice(i + 1)])}
            >
              Move up
            </button>
            <button type="button" className="plain" aria-label={`Remove ${person.name}`} onClick={() => onChange(top.filter((t) => t !== person))}>
              Remove
            </button>
          </li>
        ))}
      </ol>
      <ErrorNote message={error} retry={reload} />
      {top.length < TOP_LIMIT && available.length > 0 && (
        <label>
          Add someone
          <select value="" onChange={(e) => onChange([...top, available.find((m) => m.id === e.target.value)!])}>
            <option value="" disabled>
              Choose a person
            </option>
            {available.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {data && !top.length && !available.length && <p>Once more of the family joins, you can pick your favorites here.</p>}
    </>
  );
}
