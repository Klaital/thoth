import { Link } from "react-router-dom";
import { MtgSet, useSets } from "../api/sets";

// The set's icon, drawn in the current text colour (Scryfall's SVGs are black).
export function SetIcon({ set, size = 14 }: { set?: MtgSet; size?: number }) {
  if (!set?.iconSvgUri) return null;
  const url = `url("${set.iconSvgUri}")`;
  return (
    <span
      className="set-icon"
      aria-hidden="true"
      style={{ width: size, height: size, maskImage: url, WebkitMaskImage: url }}
    />
  );
}

interface Props {
  code: string;
  // Also print the set's name after the code.
  showName?: boolean;
  // Link to the set's checklist page (default true).
  link?: boolean;
}

// Shows which set a card is from: icon and code, with the full name and
// release year on hover. Falls back to the bare code if the set is unknown.
export default function SetBadge({ code, showName, link = true }: Props) {
  const sets = useSets();
  const lower = code.toLowerCase();
  const set = sets.get(lower);
  const year = set?.releasedAt?.slice(0, 4);
  const title = set ? `${set.name}${year ? ` (${year})` : ""}` : undefined;
  const body = (
    <>
      <SetIcon set={set} />
      <span className="set-code">{code.toUpperCase()}</span>
      {showName && set && <span className="set-name">{set.name}</span>}
    </>
  );
  if (link) {
    return (
      <Link to={`/sets/${encodeURIComponent(lower)}`} className="set-badge" title={title}>
        {body}
      </Link>
    );
  }
  return <span className="set-badge" title={title}>{body}</span>;
}
