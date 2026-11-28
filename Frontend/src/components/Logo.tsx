import Image from "next/image";

// The horizontal logo. One picture, sized for how it is shown (it is never drawn larger than about 190 px wide). On a light page the
// theme darkens the gold to bronze with a CSS filter (see .logo in fx.css), because the lettering that looks right on dark is too pale on white.
export default function Logo({ height, className = "", priority = false }: { height: number; className?: string; priority?: boolean }) {
  return <Image className={`logo ${className}`} src="/brand/logo-horizontal.webp" alt="Exotic Dental Solutions" width={360} height={116} priority={priority} style={{ height, width: "auto" }} />;
}
