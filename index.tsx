import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

// Shadow Data Prevention (Zero Trust Audit)
// Strip full error objects out of the JS console in production to prevent 
// malicious extensions from reading session ids, PG traces, or JWT tokens.
if ((import.meta as any).env.PROD) {
  const originalError = console.error;
  console.error = (...args) => {
    const sanitizedArgs = args.map(arg => {
      if (typeof arg === 'object' && arg !== null) {
        if ('code' in arg || 'message' in arg) {
          return `[Protected Error Obj]: ${arg.message || 'Details suppressed'}`;
        }
        return '[Protected Object]';
      }
      return arg;
    });
    originalError.apply(console, sanitizedArgs);
  };
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
