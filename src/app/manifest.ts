import type { MetadataRoute } from "next";

// Lets a phone add the portal to its home screen and open it like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ghassan's portal",
    short_name: "Portal",
    start_url: "/",
    display: "standalone",
    background_color: "#030412",
    theme_color: "#030412",
    // The portal mark (src/app/icon.svg). Android crops the maskable one to its own shape,
    // so its artwork sits inside the middle 80%.
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
