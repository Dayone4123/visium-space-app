import React from 'react';
import { Loader2 } from 'lucide-react';

interface SpinnerProps {
    size?: 'sm' | 'md' | 'lg';
    className?: string;
    light?: boolean;
}

export const Spinner: React.FC<SpinnerProps> = ({ size = 'md', className = '', light = false }) => {
    const sizeClasses = {
        sm: 'w-3 h-3',
        md: 'w-4 h-4',
        lg: 'w-5 h-5',
    };

    const colorClass = light ? 'text-white/80' : 'text-gray-400';

    return (
        <Loader2
            className={`animate-spin ${sizeClasses[size]} ${colorClass} ${className}`}
        />
    );
};
