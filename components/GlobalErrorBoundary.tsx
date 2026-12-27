import React, { Component, ReactNode } from 'react';
import { sanitizeLogValue } from '../services/logSanitizer';

interface Props {
    children?: ReactNode;
}

interface State {
    hasError: boolean;
}

export class GlobalErrorBoundary extends React.Component<Props, State> {
    public state: State = {
        hasError: false
    };

    public static getDerivedStateFromError(_: Error): State {
        return { hasError: true };
    }

    public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error('Uncaught error in application boundary:', sanitizeLogValue(error), sanitizeLogValue(errorInfo));
    }

    public render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center p-8 text-center h-full w-full bg-[#f9f8f7]">
                    <div className="bg-white p-8 rounded-lg shadow-sm border border-brand-100 max-w-md w-full">
                        <h2 className="text-2xl font-serif font-bold text-gray-900 mb-4">Упс, что-то пошло не так</h2>
                        <p className="text-gray-500 mb-6 text-sm">Этот раздел временно недоступен из-за внутренней ошибки. Обновите страницу — если проблема сохранится, напишите в поддержку.</p>
                        <button
                            onClick={() => window.location.reload()}
                            className="bg-gray-900 text-white w-full py-3 px-4 rounded-sm text-sm uppercase tracking-widest font-bold hover:bg-black transition-colors"
                        >
                            Обновить страницу
                        </button>
                    </div>
                </div>
            );
        }

        return (this as any).props.children;
    }
}
