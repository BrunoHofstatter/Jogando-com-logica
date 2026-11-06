import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { unseenLessons } from "../../Shared/Tutorial/tutorialHistory";
import { hasActiveSPTTTMultiplayerSession } from "../Hooks/useSPTTTMultiplayer";
import { ROUTES } from "../../routes";
import { SPTTT_TUTORIAL } from "./lesson";
import { validateReturn } from "./navigation";

export default function TutorialGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  if (!hasActiveSPTTTMultiplayerSession() && unseenLessons([SPTTT_TUTORIAL]).length) {
    return <Navigate to={ROUTES.SPTTT_TUTORIAL} replace state={{ tutorialReturn: validateReturn({ destination: location.pathname, difficulty: location.state?.difficulty }) }} />;
  }
  return <>{children}</>;
}
