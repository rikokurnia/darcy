"use client";
import { useEffect } from "react";

export function Motion() {
  useEffect(() => {
    const art = document.querySelectorAll(".darcy .diagram, .darcy .terrain");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          entry.target.classList.toggle("asleep", !entry.isIntersecting);
      },
      { rootMargin: "90px" },
    );
    art.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  return null;
}
