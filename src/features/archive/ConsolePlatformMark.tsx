import type { ConsolePlatform } from "../../services/consoleArchive";
import playstation from "./platforms/playstation.svg";
import xbox from "./platforms/xbox.svg";

export function ConsolePlatformMark({
  platform,
}: {
  platform: ConsolePlatform;
}) {
  const name = platform === "xbox" ? "Xbox" : "PlayStation";
  return (
    <img
      className="console-platform-mark"
      src={platform === "xbox" ? xbox : playstation}
      alt={name}
      width={20}
      height={20}
    />
  );
}
