// Generated from the Supabase project schema (public). Regenerate after every migration.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '17.1';
  };
  public: {
    Tables: {
      boards: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          position: number;
          revision: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          data: NonNullable<Json>;
          id: string;
          position?: number;
          revision?: number;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          position?: number;
          revision?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      provider_credentials: {
        Row: {
          base_url: string;
          model: string;
          models: NonNullable<Json>;
          provider: string;
          secret: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          base_url?: string;
          model?: string;
          models?: NonNullable<Json>;
          provider: string;
          secret?: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          base_url?: string;
          model?: string;
          models?: NonNullable<Json>;
          provider?: string;
          secret?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      stream_leases: {
        Row: { expires_at: string; id: string; kind: string; user_id: string };
        Insert: { expires_at: string; id?: string; kind: string; user_id?: string };
        Update: { expires_at?: string; id?: string; kind?: string; user_id?: string };
        Relationships: [];
      };
      workspace_meta: {
        Row: {
          current_id: string | null;
          organization: Json | null;
          revision: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          current_id?: string | null;
          organization?: Json | null;
          revision?: number;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          current_id?: string | null;
          organization?: Json | null;
          revision?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      acquire_stream_lease: {
        Args: { p_kind: string; p_seconds: number };
        Returns: string;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
