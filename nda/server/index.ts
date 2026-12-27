import postgres from 'npm:postgres@3.4.7';
import { serve } from './serve.js';
Deno.serve(serve({ postgres, env: (k: string) => Deno.env.get(k), name: 'nda', schema: 'nda', key: 'nda_file_key', main: 'https://nda.craft4sense.co', sites: ['https://nda.craft4sense.co', 'https://project-nem3r.vercel.app'] }));
