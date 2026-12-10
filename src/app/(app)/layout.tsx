import { BarraNavegacion } from "@/components/ui";

export default function LayoutApp({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <BarraNavegacion />
    </>
  );
}
