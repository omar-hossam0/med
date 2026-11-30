import { ArLens } from "@/components/ar/ArLens";

export const metadata = {
  title: "Medora Lens — AR prototype",
  description:
    "A marker-anchored AR concept: point the phone at a Medora card and the visit record rises out of it.",
};

export default function ArPage() {
  return <ArLens />;
}
