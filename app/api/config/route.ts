import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/config';

export async function GET() {
  try {
    const config = loadConfig();
    return NextResponse.json({ success: true, config });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load configuration';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
