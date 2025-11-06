import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    // Validate environment variable
    if (!process.env.MANAGEMENT_TOKEN) {
      return NextResponse.json(
        { error: "MANAGEMENT_TOKEN is not configured" },
        { status: 500 }
      );
    }

    const { room_id, role } = await req.json();

    // Validate request body
    if (!room_id || !role) {
      return NextResponse.json(
        { error: "room_id and role are required" },
        { status: 400 }
      );
    }

    // Correct 100ms API endpoint for generating room codes
    const apiUrl = `https://api.100ms.live/v2/room-codes/room/${room_id}`;
    
    console.log("Generating room code:", { room_id, role, apiUrl });

    const res = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.MANAGEMENT_TOKEN}`,
      },
      body: JSON.stringify({ role }),
    });

    const text = await res.text();
    console.log("100ms API response:", {
      status: res.status,
      statusText: res.statusText,
      body: text,
    });

    if (!res.ok) {
      let errorDetails = text;
      try {
        const errorJson = JSON.parse(text);
        errorDetails = errorJson;
      } catch {
        // Keep as text if not JSON
      }

      return NextResponse.json(
        {
          error: "Failed to generate room code",
          status: res.status,
          details: errorDetails,
        },
        { status: res.status }
      );
    }

    // Parse successful response
    if (!text || text.trim() === "") {
      return NextResponse.json(
        { error: "Empty response from 100ms API" },
        { status: 500 }
      );
    }

    const data = JSON.parse(text);
    return NextResponse.json(data);
  } catch (err) {
    console.error("Generate code error:", err);
    return NextResponse.json(
      {
        error: "Internal server error",
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
