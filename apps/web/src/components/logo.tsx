import { useLoaderData } from "@tanstack/react-router";

// The Flowcenter mark, square, sized to sit level with text next to it.
export default function Logo({ size = 24 }: { size?: number }) {
  return <img src="/flowcenter-logo.svg" alt="" width={size} height={size} className="shrink-0" style={{ width: size, height: size }} />;
}

// Visitor-facing pages show the workspace's own logo once it has one.
export function WorkspaceLogo({ size = 24 }: { size?: number }) {
  const logo = useLoaderData({ from: "__root__" })?.workspace.logoUrl;
  if (!logo) return <Logo size={size} />;
  return <img src={logo} alt="" width={size} height={size} className="shrink-0 rounded-md object-cover" style={{ width: size, height: size }} />;
}
