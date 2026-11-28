"use client";

import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

/** iOS/One UI toggle (51×31). Radix provides role="switch" and keyboard support. */
export function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "relative inline-flex h-[31px] w-[51px] shrink-0 cursor-pointer items-center rounded-full bg-switch-off transition-colors duration-[220ms]",
        "data-[state=checked]:bg-ok disabled:cursor-not-allowed disabled:opacity-45",
        "forced-colors:border forced-colors:border-[CanvasText] forced-colors:data-[state=checked]:bg-[Highlight]",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-[27px] translate-x-[2px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)] transition-transform duration-[220ms] data-[state=checked]:translate-x-[22px] forced-colors:bg-[CanvasText]" />
    </SwitchPrimitive.Root>
  );
}
