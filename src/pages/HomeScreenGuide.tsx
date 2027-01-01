import type { ReactNode } from "react";
import { useMe } from "../App";
import { MyCode } from "../ui";

// Drawn to match Safari on a current iPhone. Each step's words say the same thing, so screen readers skip the pictures.

function Picture({ height, children }: { height: number; children: ReactNode }) {
  return (
    <svg className="how" viewBox={`0 0 320 ${height}`} aria-hidden>
      {children}
    </svg>
  );
}

/** Line drawings on a 24 x 24 grid, centered on x, y. */
function Icon({ x, y, d, color = "#111" }: { x: number; y: number; d: string; color?: string }) {
  return <path d={d} transform={`translate(${x - 12} ${y - 12})`} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
}

const SHARE = "M12 15V3M8 6.5 12 2.5 16 6.5M8 10H5V21H19V10H16";
const BOOKMARK = "M7 3H17V21L12 16.5 7 21Z";
const BOOK = "M12 6C10 4 6 4 3 5V19C6 18 10 18 12 20 14 18 18 18 21 19V5C18 4 14 4 12 6V20";
const COPY = "M9 3H15L19 7V16H9ZM9 8H5V21H15V16";
const GLASSES = "M10.5 12A4 4 0 1 1 2.5 12 4 4 0 1 1 10.5 12M21.5 12A4 4 0 1 1 13.5 12 4 4 0 1 1 21.5 12M10.5 11.5Q12 10.5 13.5 11.5";
const CHEVRON_DOWN = "M5 9 12 16 19 9";
const STAR = "M12 3 14.7 9 21 9.6 16.2 13.9 17.7 20.5 12 17 6.3 20.5 7.8 13.9 3 9.6 9.3 9Z";
const FIND = "M17 9V3H5V21H10M8 7H14M8 11H11M18 15.5A3 3 0 1 1 12 15.5 3 3 0 1 1 18 15.5M17.2 17.8 20 21";
const PLUS_BOX = "M7 3H17Q21 3 21 7V17Q21 21 17 21H7Q3 21 3 17V7Q3 3 7 3ZM12 8V16M8 12H16";

/** What to tap. */
const Ring = (box: { x: number; y: number; width: number; height: number; rx: number }) => <rect {...box} className="ring" />;

const AddressBar = () => (
  <Picture height={84}>
    <rect width="320" height="84" fill="#23272e" />
    <g fill="#8b9099">
      <circle cx="40" cy="42" r="20" />
      <rect x="68" y="22" width="184" height="40" rx="20" />
      <circle cx="280" cy="42" r="20" />
    </g>
    <Icon x={39} y={42} d="M15 5 8 12 15 19" />
    <Icon x={90} y={42} d="M5 7H19M5 12H19M5 17H14" />
    <text x="165" y="47" textAnchor="middle" fontSize="14">
      hestiaonline.app
    </text>
    <Icon x={232} y={42} d="M18 9A7 7 0 1 0 19 13M18.5 4V9H13.5" />
    <Icon x={280} y={42} d="M8 8H20V20H8ZM16 8V4H4V16H8" />
    <Ring x={72} y={25} width={36} height={34} rx={17} />
  </Picture>
);

const Menu = () => (
  <Picture height={160}>
    <rect x="40" y="10" width="240" height="140" rx="22" fill="#fff" />
    {[
      [SHARE, "Share"],
      [BOOKMARK, "Add to Bookmarks"],
      [BOOK, "Add Bookmark to…"],
    ].map(([d, label], i) => (
      <g key={label}>
        <Icon x={72} y={38 + i * 42} d={d} />
        <text x="98" y={43.5 + i * 42} fontSize="16">
          {label}
        </text>
      </g>
    ))}
    <Ring x={48} y={19} width={224} height={38} rx={14} />
  </Picture>
);

const ShareSheet = () => (
  <Picture height={124}>
    {[
      [COPY, "Copy"],
      [BOOKMARK, "Add to", "Bookmarks"],
      [GLASSES, "Add to", "Reading List"],
      [CHEVRON_DOWN, "View More"],
    ].map(([d, ...label], i) => (
      <g key={d}>
        <circle cx={44 + i * 77} cy="44" r="26" fill="#d5d7db" />
        <Icon x={44 + i * 77} y={44} d={d} />
        {label.map((line, n) => (
          <text key={line} x={44 + i * 77} y={88 + n * 15} textAnchor="middle" fontSize="12">
            {line}
          </text>
        ))}
      </g>
    ))}
    <Ring x={239} y={10} width={72} height={88} rx={14} />
  </Picture>
);

const LongList = () => (
  <Picture height={176}>
    <rect x="14" y="10" width="292" height="156" rx="20" fill="#fff" />
    {[
      [STAR, "Add to Favorites"],
      [FIND, "Find on Page"],
      [PLUS_BOX, "Add to Home Screen"],
    ].map(([d, label], i) => (
      <g key={label}>
        <Icon x={44} y={38 + i * 50} d={d} />
        <text x="68" y={43.5 + i * 50} fontSize="16">
          {label}
        </text>
        {i < 2 && <path d={`M68 ${63 + i * 50}H290`} stroke="#d5d7db" />}
      </g>
    ))}
    <Ring x={20} y={118} width={280} height={40} rx={14} />
  </Picture>
);

const Confirm = () => (
  <Picture height={124}>
    <rect x="14" y="10" width="292" height="104" rx="20" fill="#fff" />
    <text x="34" y="41" fontSize="16" fontWeight="bold">
      Add to Home Screen
    </text>
    <rect x="234" y="20" width="58" height="32" rx="16" fill="#0a7aff" />
    <text x="263" y="41" textAnchor="middle" fontSize="15" fontWeight="bold" fill="#fff">
      Add
    </text>
    <image href="/apple-touch-icon.png" x="34" y="62" width="40" height="40" />
    <text x="86" y="87" fontSize="16">
      Hestia
    </text>
    <Ring x={228} y={14} width={70} height={44} rx={20} />
  </Picture>
);

const HomeScreen = () => (
  <Picture height={116}>
    {[0, 1, 2, 3].map((i) => i !== 1 && <rect key={i} x={24 + i * 74} y="18" width="52" height="52" rx="12" fill="#c6cad1" />)}
    <clipPath id="app-icon">
      <rect x="98" y="18" width="52" height="52" rx="12" />
    </clipPath>
    <image href="/apple-touch-icon.png" x="98" y="18" width="52" height="52" clipPath="url(#app-icon)" />
    <text x="124" y="88" textAnchor="middle" fontSize="12">
      Hestia
    </text>
    <Ring x={88} y={9} width={72} height={90} rx={16} />
  </Picture>
);

/** Always reachable from Family, whatever device someone is on. */
export function HomeScreenPage() {
  return (
    <>
      <h1>Add to home screen</h1>
      <HomeScreenGuide />
      <section className="box">
        <h2>On an Android phone</h2>
        <p>
          Open Hestia in Chrome, tap the ⋮ menu at the top, then tap <strong>Add to Home screen</strong>.
        </p>
      </section>
    </>
  );
}

export function HomeScreenGuide() {
  const { me } = useMe();
  return (
    <section className="box">
      <h2>On an iPhone or iPad</h2>
      <p>Notifications only work once Hestia is on your home screen. It takes about a minute. Open Hestia in Safari, then:</p>
      <ol className="steps">
        <li>
          Tap the <strong>lines</strong> beside the address at the bottom of the screen.
          <AddressBar />
        </li>
        <li>
          Tap <strong>Share</strong>.
          <Menu />
        </li>
        <li>
          Tap <strong>View More</strong>.
          <ShareSheet />
        </li>
        <li>
          Scroll down and tap <strong>Add to Home Screen</strong>.
          <LongList />
        </li>
        <li>
          Tap <strong>Add</strong>. If you see a switch for <strong>Open as Web App</strong>, leave it on.
          <Confirm />
        </li>
        <li>
          Open <strong>Hestia</strong> from your home screen, then turn on notifications from its Home page, or from <strong>Family</strong>, then <strong>Notifications</strong>.
          <HomeScreen />
        </li>
      </ol>
      <h3>If it asks you to sign in</h3>
      <p>
        Come back to this page for a code. Then, in the home screen app, enter <strong>{me.email}</strong>, tap{" "}
        <strong>I already have a code</strong>, and type it in.
      </p>
      <div>
        <MyCode />
      </div>
      <h3>If your screen looks different</h3>
      <p>
        Look for the Share button, a square with an arrow pointing up. It may be at the top or bottom of the screen, or behind a ••• button.
        Then carry on from step 3.
      </p>
    </section>
  );
}
