"use client";

import { User } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";

/**
 * Sign Up gender field.
 *
 * This was the reference implementation for the shared animated Select, and
 * it duplicated ~150 lines of trigger/listbox/keyboard code. It is now a thin
 * wrapper over `SelectField`, so the Sign Up page keeps its approved look
 * (50px trigger, 14px radius, user icon) and its motion while every other
 * select in the product shares the same behaviour.
 *
 * The previous version's rectangular focus frame came from the global
 * `:focus-visible` rule painting an outline around the programmatically
 * focused listbox — that rule now excludes listboxes, and the panel is a fully
 * opaque surface with a non-green selected row.
 */

const OPTIONS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
  { value: "undisclosed", label: "Prefer not to say" },
];

type Props = {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
};

export function GenderField({ id, label, placeholder, value, onChange, error }: Props) {
  return (
    <SelectField
      id={id}
      label={label}
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      error={error}
      options={OPTIONS}
      icon={User}
      iconSize={17}
      height={50}
      radiusClassName="rounded-[14px]"
      iconClassName="text-ink-muted"
    />
  );
}
