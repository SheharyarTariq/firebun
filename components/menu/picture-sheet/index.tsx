"use client";

import { useState } from "react";
import { ImageOff, Search } from "lucide-react";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import ItemPicture from "@/components/common/ItemPicture";
import SectionHeading from "@/components/common/SectionHeading";
import { cn } from "@/utils/cn";
import { FOOD_IMAGE_GROUPS, FOOD_IMAGES, foodImagePath } from "@/utils/food-images";

interface PictureSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string | null;
  /** Picking closes the sheet; null is "No picture". */
  onPick: (path: string | null) => void;
}

/** Every ready-made picture, grouped and searchable. One tap picks. */
export default function PictureSheet({ open, onOpenChange, value, onPick }: PictureSheetProps) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = FOOD_IMAGES.filter(
    (i) => q === "" || i.label.toLowerCase().includes(q) || i.words.some((w) => w.includes(q))
  );

  const pick = (path: string | null) => {
    setQuery("");
    onPick(path);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Choose a picture"
      footer={
        <Button variant="outline" size="lg" className="w-full" startIcon={<ImageOff className="h-4 w-4" />} onClick={() => pick(null)}>
          No picture
        </Button>
      }
    >
      {/* A steady height, so the sheet does not jump about while the search narrows the list. */}
      <div className="min-h-[50dvh] space-y-4">
        <Input
          type="search"
          aria-label="Search pictures"
          placeholder="Search pictures"
          startIcon={<Search className="h-5 w-5" />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {matches.length === 0 && (
          <EmptyState icon={Search} title="No picture like that" description="Try a simpler word, like burger or juice." />
        )}
        {FOOD_IMAGE_GROUPS.map((group) => {
          const images = matches.filter((i) => i.group === group);
          if (images.length === 0) return null;
          return (
            <section key={group} className="space-y-2">
              <SectionHeading>{group}</SectionHeading>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                {images.map((i) => {
                  const path = foodImagePath(i.key);
                  const selected = path === value;
                  return (
                    <button
                      key={i.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => pick(path)}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-field px-1 py-2 transition-colors active:bg-surface-2",
                        selected && "bg-brand/10 ring-2 ring-brand-strong"
                      )}
                    >
                      <ItemPicture src={path} className="h-12 w-12" />
                      <span className="w-full truncate text-center text-xs">{i.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </BottomSheet>
  );
}
