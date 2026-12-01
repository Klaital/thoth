import { formatUsd, parsePrice } from "../api/price";
import { DeckValue } from "../api/types";

// "$35.00 · $12.00 owned · $23.00 to buy". compact drops the labels' detail
// for deck tiles.
export default function DeckValueSummary({ value, compact = false }: { value?: DeckValue; compact?: boolean }) {
  const total = parsePrice(value?.totalValueUsd);
  if (total === null) return null;
  const owned = parsePrice(value?.ownedValueUsd) ?? 0;
  const missing = parsePrice(value?.missingValueUsd) ?? 0;
  return (
    <span className={`deck-value${compact ? " deck-value-compact" : ""}`}>
      <span className="deck-value-total" title="Owned copies at their own price, the rest at the reference price">
        {compact ? formatUsd(total) : <>Value <strong>{formatUsd(total)}</strong></>}
      </span>
      <span className="deck-value-owned">{formatUsd(owned)} owned</span>
      <span className={missing > 0 ? "deck-value-missing" : "deck-value-owned"}>{formatUsd(missing)} to buy</span>
    </span>
  );
}
