import React from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';
import {
    Armchair,
    Baby,
    BedDouble,
    Briefcase,
    Building2,
    ChefHat,
    DoorOpen,
    LayoutGrid,
    Layers,
    LampCeiling,
    Mail,
    Package,
    Palette,
    Plug,
    Shirt,
    ShowerHead,
    Sofa,
    Trees,
    Users,
    Utensils,
    Wine,
} from 'lucide-react';

/** Лестница — в lucide 0.292 нет готовой иконки. */
const StairsIcon = React.forwardRef<SVGSVGElement, LucideProps>(function StairsIcon(
    { color = 'currentColor', size = 24, strokeWidth = 2, absoluteStrokeWidth, className, ...rest },
    ref,
) {
    const sw = absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth;
    return (
        <svg
            ref={ref}
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke={color}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={className}
            {...rest}
        >
            <path d="M3 21h5v-4h4v-4h4V9h5V3" />
        </svg>
    );
});

/** Стиральная машина — в lucide 0.292 нет готовой иконки. */
const WashingMachineIcon = React.forwardRef<SVGSVGElement, LucideProps>(function WashingMachineIcon(
    { color = 'currentColor', size = 24, strokeWidth = 2, absoluteStrokeWidth, className, ...rest },
    ref,
) {
    const sw = absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth;
    return (
        <svg
            ref={ref}
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke={color}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={className}
            {...rest}
        >
            <rect x="4" y="2" width="16" height="20" rx="2" />
            <circle cx="12" cy="14" r="5" />
            <circle cx="8" cy="6" r="0.8" />
            <circle cx="11.5" cy="6" r="0.8" />
        </svg>
    );
});

const STEP_ICONS: Record<string, LucideIcon> = {
    lifestyle: Users,
    object: Building2,
    spec: Armchair,
    aesthetics: Palette,
    finishes: Layers,
    lighting: LampCeiling,
    room_selector: LayoutGrid,
    engineering: Plug,
    contacts: Mail,
};

const ROOM_ICONS: Record<string, LucideIcon> = {
    hallway: DoorOpen,
    kitchen_living: Utensils,
    kitchen: ChefHat,
    dining: Wine,
    living_room: Sofa,
    bedroom: BedDouble,
    kids_room: Baby,
    bathroom: ShowerHead,
    wardrobe_room: Shirt,
    office: Briefcase,
    laundry: WashingMachineIcon,
    stairs: StairsIcon,
    terrace: Trees,
    other: Package,
};

const resolveIcon = (stepId: string, roomKey?: string): LucideIcon =>
    STEP_ICONS[stepId] ?? (roomKey ? ROOM_ICONS[roomKey] : undefined) ?? LayoutGrid;

type BadgeSize = 'step' | 'room';

const badgeClass: Record<BadgeSize, string> = {
    step: 'flex h-11 w-11 shrink-0 items-center justify-center rounded-sm bg-brand-50 text-brand-800',
    room: 'flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-brand-50 text-brand-800',
};

export const BriefStepIcon: React.FC<{ stepId: string; roomKey?: string }> = ({ stepId, roomKey }) => {
    const Icon = resolveIcon(stepId, roomKey);
    return (
        <div className={badgeClass.step} aria-hidden>
            <Icon size={22} strokeWidth={1.5} />
        </div>
    );
};

export const BriefRoomIcon: React.FC<{ roomKey: string }> = ({ roomKey }) => {
    const Icon = ROOM_ICONS[roomKey] ?? Package;
    return (
        <div className={badgeClass.room} aria-hidden>
            <Icon size={18} strokeWidth={1.5} />
        </div>
    );
};
