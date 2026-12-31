import React from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * The line sits on the edge under the tabs, and the pill follows the curve of its track. The chosen tab keeps its
 * weight, so its neighbours don't move. No focus frame: Safari draws it after a click too, and moving the focus with
 * the arrow keys selects the tab, so the selection already shows where the focus is.
 */
const NO_FRAME = "outline-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-0";
const TRIGGER = {
  line: `${NO_FRAME} rounded-none px-2.5 group-data-horizontal/tabs:after:bottom-[-3px] group-data-horizontal/tabs:after:h-[3px] after:rounded-t-full after:bg-primary`,
  default: `${NO_FRAME} rounded-4xl px-3 data-active:shadow-sm`,
};

/**
 * A row of tabs that switches a view or a mode. Navigation between steps uses the "line" variant;
 * small mode switches use the default pill list. Actions are always Buttons, never tabs.
 */
export function SegTabs<T extends string>(props: {
  value: T;
  onChange: (value: T) => void;
  items: Array<{ value: T; label: React.ReactNode }>;
  variant?: "default" | "line";
  className?: string;
}) {
  return (
    <Tabs value={props.value} onValueChange={(v) => props.onChange(v as T)} className={props.className}>
      <TabsList variant={props.variant ?? "default"}>
        {props.items.map((item) => (
          <TabsTrigger key={item.value} value={item.value} className={TRIGGER[props.variant ?? "default"]}>
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
