import { createClient } from "npm:@supabase/supabase-js@2";
import { Chess } from "npm:chess.js@1.4.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

function parseControl(value: string) {
  const [minutes, increment = "0"] = value.split("+");
  return {
    initial: Math.max(1, Number(minutes) || 5) * 60_000,
    increment: Math.max(0, Number(increment) || 0) * 1_000,
  };
}
function roomCode() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Sign in required" }, 401);
    const admin = createClient(url, service);
    if (user.is_anonymous || !user.email) return json({ error: "Online play requires a permanent email account. Link your email or sign in first." }, 403);
    const { data: profile, error: profileError } = await admin.from("chess_profiles").select("username").eq("user_id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.username || !/^[A-Za-z0-9_]{3,18}$/.test(profile.username)) return json({ error: "Save a valid username before entering online matchmaking." }, 403);
    const { data: suspension } = await admin.from("chess_user_suspensions").select("expires_at").eq("user_id", user.id).maybeSingle();
    if (suspension && (!suspension.expires_at || new Date(suspension.expires_at).getTime() > Date.now())) {
      return json({ error: "This account is currently suspended from online play and chat." }, 403);
    }
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "create" || action === "queue") {
      const tc = String(body.time_control || "5+0");
      const clock = parseControl(tc);
      const { data: waiting } = await admin.from("chess_matches").select("*")
        .eq("status", "waiting").eq("time_control", tc).is("black_player", null)
        .neq("white_player", user.id).order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (waiting && action === "queue") {
        const { data: joined, error } = await admin.from("chess_matches").update({
          black_player: user.id, status: "active", turn_started_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("id", waiting.id).eq("status", "waiting").is("black_player", null).select().maybeSingle();
        if (!error && joined) return json({ match: joined, player_color: "b" });
      }
      if (action === "create") {
        const { data: created, error } = await admin.from("chess_matches").insert({
          room_code: roomCode(), white_player: user.id, status: "waiting", time_control: tc,
          white_time_ms: clock.initial, black_time_ms: clock.initial, increment_ms: clock.increment,
        }).select().single();
        if (error) throw error;
        return json({ match: created, player_color: "w" });
      }
      const { data: created, error } = await admin.from("chess_matches").insert({
        room_code: roomCode(), white_player: user.id, status: "waiting", time_control: tc,
        white_time_ms: clock.initial, black_time_ms: clock.initial, increment_ms: clock.increment,
      }).select().single();
      if (error) throw error;
      return json({ match: created, player_color: "w" });
    }

    if (action === "join") {
      const code = String(body.room_code || "").trim().toUpperCase();
      if (!code) return json({ error: "Enter a room code" }, 400);
      const { data: room } = await admin.from("chess_matches").select("*").eq("room_code", code).eq("status", "waiting").is("black_player", null).maybeSingle();
      if (!room) return json({ error: "Room not found or already full" }, 404);
      if (room.white_player === user.id) return json({ error: "You created this room" }, 400);
      const { data: joined, error } = await admin.from("chess_matches").update({
        black_player: user.id, status: "active", turn_started_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq("id", room.id).eq("status", "waiting").is("black_player", null).select().maybeSingle();
      if (error || !joined) return json({ error: "That room was just filled. Try another." }, 409);
      return json({ match: joined, player_color: "b" });
    }

    const matchId = String(body.match_id || "");
    const { data: match, error: readError } = await admin.from("chess_matches").select("*").eq("id", matchId).maybeSingle();
    if (readError || !match) return json({ error: "Match not found" }, 404);
    const color = match.white_player === user.id ? "w" : match.black_player === user.id ? "b" : null;
    if (!color) return json({ error: "You are not a player in this match" }, 403);
    if (action === "move") {
      if (match.status !== "active") return json({ error: "Match is not active" }, 409);
      if (match.turn !== color) return json({ error: "It is not your turn" }, 409);
      const chess = new Chess(match.fen);
      const now = Date.now();
      const started = match.turn_started_at ? new Date(match.turn_started_at).getTime() : now;
      const elapsed = Math.max(0, now - started);
      const moverTime = color === "w" ? Number(match.white_time_ms) : Number(match.black_time_ms);
      if (elapsed >= moverTime) {
        const result = color === "w" ? "0-1" : "1-0";
        const { data: ended, error } = await admin.from("chess_matches").update({ status: "completed", result, updated_at: new Date().toISOString() }).eq("id", matchId).eq("status", "active").select().single();
        if (error) throw error;
        return json({ match: ended, error: "Your clock expired" });
      }
      const from = String(body.from || "");
      const to = String(body.to || "");
      const promotion = body.promotion ? String(body.promotion) : undefined;
      try { chess.move({ from, to, promotion }); } catch { return json({ error: "Illegal move" }, 400); }
      const nextColor = chess.turn();
      const remaining = Math.max(0, moverTime - elapsed) + Number(match.increment_ms || 0);
      const update = {
        fen: chess.fen(), moves: [...(match.moves || []), chess.history().at(-1)],
        turn: nextColor, turn_started_at: new Date().toISOString(),
        white_time_ms: color === "w" ? remaining : Number(match.white_time_ms),
        black_time_ms: color === "b" ? remaining : Number(match.black_time_ms),
        status: chess.isGameOver() ? "completed" : "active",
        result: chess.isCheckmate() ? (color === "w" ? "1-0" : "0-1") : chess.isDraw() ? "1/2-1/2" : null,
        updated_at: new Date().toISOString(),
      };
      const { data: updated, error } = await admin.from("chess_matches").update(update)
        .eq("id", matchId).eq("status", "active").eq("turn", color).select().single();
      if (error) throw error;
      return json({ match: updated });
    }
    if (action === "resign") {
      const { data: ended, error } = await admin.from("chess_matches").update({
        status: "completed", result: color === "w" ? "0-1" : "1-0", updated_at: new Date().toISOString()
      }).eq("id", matchId).eq("status", "active").select().single();
      if (error) throw error;
      return json({ match: ended });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});