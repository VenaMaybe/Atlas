/** Recursive JSON data for editor state; declaration only, no runtime dependency. */
export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject { [key: string]: Json; }
