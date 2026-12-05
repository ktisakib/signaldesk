import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@/lib/api";
import Studio from "@/components/Studio";
import TvPortal from "@/components/TvPortal";

export default function HomeEntry() {
  const [inTauri, setInTauri] = useState(isTauri);
  const [isLocalStudio, setIsLocalStudio] = useState(false);

  useEffect(() => {
    if (!inTauri && isTauri()) {
      setInTauri(true);
    }
  }, [inTauri]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (inTauri || isLocalStudio) {
      document.documentElement.classList.add("dark");
      document.body.className = "bg-[#121214] text-white min-h-screen";
    } else {
      document.documentElement.classList.remove("dark");
      document.body.className = "bg-white text-[#18181b] min-h-screen";
    }
  }, [inTauri, isLocalStudio]);

  const handleNotRelay = useCallback(async () => {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as { service?: string };
        if (data.service === "signaldesk") {
          setIsLocalStudio(true);
        }
      }
    } catch {
      // Keep TvPortal active when health probe fails
    }
  }, []);

  if (inTauri || isLocalStudio) {
    return <Studio />;
  }
  return <TvPortal onNotRelay={handleNotRelay} />;
}
