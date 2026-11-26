// Optional Supabase Edge Function for Automated UPI Gateway Orders
// Deploy with: supabase functions deploy create-upi-order
// Set secrets:
//   supabase secrets set UPI_GATEWAY_BASE_URL=https://api.your-upi-gateway.com
//   supabase secrets set UPI_GATEWAY_API_KEY=your_secret_api_key

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { batch_id, batch_slug, amount_inr, user_id } = await req.json();
    const baseUrl = Deno.env.get('UPI_GATEWAY_BASE_URL');
    const apiKey = Deno.env.get('UPI_GATEWAY_API_KEY');

    if (!baseUrl || !apiKey) {
      return new Response(
        JSON.stringify({ error: 'UPI Gateway secrets are not configured.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const gatewayRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        amount: amount_inr,
        currency: 'INR',
        reference_id: `${batch_slug}-${user_id.slice(0, 8)}-${Date.now()}`,
        metadata: { batch_id, user_id },
      }),
    });

    const data = await gatewayRes.json();
    if (!gatewayRes.ok) {
      return new Response(JSON.stringify({ error: data?.message || 'Gateway error' }), {
        status: gatewayRes.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({
        order_id: data.order_id || data.id,
        upi_intent: data.upi_intent || null,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
