import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import CardImage, { largeImageUri } from "./CardImage";

const normal = "https://cards.scryfall.io/normal/front/a/b/ab12.jpg?1700000000";

afterEach(cleanup);

test("largeImageUri swaps Scryfall's size and leaves other URLs alone", () => {
  expect(largeImageUri(normal)).toBe("https://cards.scryfall.io/large/front/a/b/ab12.jpg?1700000000");
  expect(largeImageUri("https://cards.scryfall.io/small/front/a/b/ab12.jpg"))
    .toBe("https://cards.scryfall.io/large/front/a/b/ab12.jpg");
  expect(largeImageUri("https://example.com/normal/x.jpg")).toBe("https://example.com/normal/x.jpg");
});

test("hovering a thumbnail shows the large image until the mouse leaves", () => {
  render(<CardImage src={normal} alt="Lightning Bolt" className="card-thumb" />);
  const thumb = screen.getByAltText("Lightning Bolt");
  expect(screen.queryByTestId("card-preview")).toBeNull();

  fireEvent.mouseEnter(thumb);
  const preview = screen.getByTestId("card-preview");
  expect(preview.getAttribute("src")).toBe(largeImageUri(normal));

  fireEvent.mouseLeave(thumb);
  expect(screen.queryByTestId("card-preview")).toBeNull();
});

test("the preview falls back to the thumbnail's image if the large one fails", () => {
  render(<CardImage src={normal} alt="Lightning Bolt" />);
  fireEvent.mouseEnter(screen.getByAltText("Lightning Bolt"));
  fireEvent.error(screen.getByTestId("card-preview"));
  expect(screen.getByTestId("card-preview").getAttribute("src")).toBe(normal);
});
