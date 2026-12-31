import { BlurIn } from "@/components/ui/blur-in";

/** New parts of a conversation ease in. Whatever was there when the page opened is simply there. */
export function Arrive({
  fresh,
  delay,
  className = "min-w-0",
  children,
}: {
  fresh: boolean;
  delay?: number;
  className?: string;
  children: React.ReactNode;
}) {
  if (!fresh) return <div className={className}>{children}</div>;
  return (
    <BlurIn trigger="mount" duration={0.36} delay={delay} className={className}>
      {children}
    </BlurIn>
  );
}
