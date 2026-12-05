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
