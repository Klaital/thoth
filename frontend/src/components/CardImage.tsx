import { CSSProperties, useState } from "react";
import { createPortal } from "react-dom";

interface Props {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
}

// Scryfall's large card image is 672×936; the preview shows it at half size.
const PREVIEW_WIDTH = 336;
const PREVIEW_HEIGHT = 468;
const GAP = 12;

/**
 * The large version of a Scryfall card image. We store the "normal" size;
 * Scryfall serves every size from the same path with the size swapped. Other
 * URLs are returned unchanged.
 */
export function largeImageUri(src: string): string {
  if (!/^https:\/\/cards\.scryfall\.io\//.test(src)) return src;
  return src.replace(/\/(small|normal)\//, "/large/");
}

// Only devices with a real pointer get previews: on touch screens a tap also
// fires mouseenter, which would leave a preview stuck over the page.
function canHover(): boolean {
  return window.matchMedia?.("(hover: hover)").matches ?? true;
}

// Beside the thumbnail, on whichever side has room, kept inside the viewport.
function previewPosition(thumb: DOMRect): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = thumb.right + GAP + PREVIEW_WIDTH <= vw
    ? thumb.right + GAP
    : Math.max(GAP, thumb.left - GAP - PREVIEW_WIDTH);
  const top = Math.min(Math.max(GAP, thumb.top + thumb.height / 2 - PREVIEW_HEIGHT / 2), vh - GAP - PREVIEW_HEIGHT);
  return { left, top: Math.max(GAP, top) };
}

/** A card thumbnail that shows the large card image while the mouse is over it. */
export default function CardImage({ src, alt, className, style }: Props) {
  const [preview, setPreview] = useState<CSSProperties | null>(null);
  const [largeFailed, setLargeFailed] = useState(false);

  return (
    <>
      <img
        src={src}
        alt={alt}
        className={className}
        style={style}
        onMouseEnter={(e) => canHover() && setPreview(previewPosition(e.currentTarget.getBoundingClientRect()))}
        onMouseLeave={() => setPreview(null)}
      />
      {preview && createPortal(
        <img
          src={largeFailed ? src : largeImageUri(src)}
          alt=""
          aria-hidden="true"
          className="card-preview"
          style={preview}
          onError={() => setLargeFailed(true)}
          data-testid="card-preview"
        />,
        document.body,
      )}
    </>
  );
}
