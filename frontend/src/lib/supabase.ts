import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ggbsgdiynhwletocxczp.supabase.co";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdnYnNnZGl5bmh3bGV0b2N4Y3pwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2ODg1MTcsImV4cCI6MjA5NTI2NDUxN30.-wHICbh7JBvopbP05StlE--i9V0RWUOW8xpjA8gp2y0";

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
