/* Board 03 — Full-resolution redesigned Home. Use ?theme=<id>&mode=light|dark to switch. */
import { HomeScreen } from "./_shared/home";
import { themeById, useParams, type Mode } from "./_shared/design";

export function HomeRedesign() {
  const p = useParams();
  const theme = themeById(p.get("theme"));
  const mode = (p.get("mode") === "dark" ? "dark" : "light") as Mode;
  return <HomeScreen theme={theme} mode={mode} />;
}

export default HomeRedesign;
