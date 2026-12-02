import { createContext } from 'react';

export const StudioUploadedArtwork = createContext<{ address: string; label: string; folder?: string }[]>([]);
