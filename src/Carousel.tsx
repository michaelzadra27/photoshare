import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Post } from "../shared/types";
import { photoUrl } from "./api";
import { altText } from "./PostCard";

/** A post's photos side by side. Swiping is the browser's own scrolling; the arrows are for mouse users. */
export function Carousel({ post, index, onIndex }: { post: Post; index: number; onIndex: (index: number) => void }) {
  const { photos } = post;
  const track = useRef<HTMLDivElement>(null);
  // The first photo loads as the post nears the screen, then each next one just before it's needed.
  const [ready, setReady] = useState(false);
  const [furthest, setFurthest] = useState(0);
  const show = (i: number) => {
    setFurthest((f) => Math.max(f, i));
    if (i !== index) onIndex(i);
  };
  const go = (i: number) => {
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.current!.scrollTo({ left: i * track.current!.clientWidth, behavior: smooth ? "smooth" : "instant" });
  };
  // The first photo sets the shape, within limits, so the feed doesn't jump while swiping.
  const ratio = Math.min(1.9, Math.max(0.8, photos[0].width / photos[0].height));
  return (
    <div className="carousel" role="group" aria-label={`${photos.length} photos`}>
      <div
        className="track"
        ref={track}
        style={{ aspectRatio: ratio }}
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget;
          if (clientWidth) show(Math.min(photos.length - 1, Math.max(0, Math.round(scrollLeft / clientWidth))));
        }}
      >
        {photos.map((photo, i) => (
          <Link key={photo.id} to={`/photo/${photo.id}`} tabIndex={i === index ? 0 : -1} draggable={false}>
            {(i === 0 || (ready && i <= furthest + 1)) && (
              <img
                src={photoUrl(photo.id, "large")}
                alt={altText(post, photo)}
                loading={i === 0 ? "lazy" : "eager"}
                draggable={false}
                onLoad={() => setReady(true)}
              />
            )}
          </Link>
        ))}
      </div>
      <span className="count" aria-live="polite">
        {index + 1} / {photos.length}
      </span>
      {index > 0 && (
        <button type="button" className="arrow previous" aria-label="Previous photo" onClick={() => go(index - 1)}>
          ‹
        </button>
      )}
      {index < photos.length - 1 && (
        <button type="button" className="arrow next" aria-label="Next photo" onClick={() => go(index + 1)}>
          ›
        </button>
      )}
    </div>
  );
}
