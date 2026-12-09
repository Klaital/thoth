import { DeckCommander } from "../api/types";
import CardImage from "./CardImage";

interface Props {
  commanders: DeckCommander[];
  size?: "small" | "large";
}

// Shows a deck's commander card(s) with their names, e.g. under the deck name.
export default function CommanderSummary({ commanders, size = "small" }: Props) {
  return (
    <div className={`commander-summary commander-summary-${size}`}>
      <div className="commander-images">
        {commanders.map((c) =>
          c.imageUri ? <CardImage key={c.cardName} src={c.imageUri} alt={c.cardName} /> : null,
        )}
      </div>
      <span className="commander-names">{commanders.map((c) => c.cardName).join(" & ")}</span>
    </div>
  );
}
