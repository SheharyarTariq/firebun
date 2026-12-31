"use client";

import { useId } from "react";
import Input from "@/components/common/Input";

/** Offered while typing so the same city is spelled one way; any other place can be typed. */
const CITIES = [
  "ABBOTTABAD", "BAHAWALPUR", "DERA GHAZI KHAN", "FAISALABAD", "GUJRANWALA", "GUJRAT", "HYDERABAD", "ISLAMABAD",
  "JHANG", "JHELUM", "KARACHI", "KASUR", "LAHORE", "LARKANA", "MARDAN", "MULTAN", "OKARA", "PESHAWAR", "QUETTA",
  "RAHIM YAR KHAN", "RAWALPINDI", "SAHIWAL", "SARGODHA", "SHEIKHUPURA", "SIALKOT", "SUKKUR", "WAH CANTT",
];

/** The city field on registration, the new-shop form and Shop settings. */
export default function CityInput(props: Omit<React.ComponentProps<typeof Input>, "list" | "caps">) {
  const listId = useId();
  return (
    <>
      <Input label="City" autoComplete="off" caps list={listId} {...props} />
      <datalist id={listId}>
        {CITIES.map((city) => (
          <option key={city} value={city} />
        ))}
      </datalist>
    </>
  );
}
