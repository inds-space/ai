const required = ["DISCORD_BOT_TOKEN", "DISCORD_APPLICATION_ID", "DISCORD_GUILD_ID"];
for (const name of required) {
  if (!process.env[name]) throw new Error(`${name} is required`);
}

const command = {
  name: "inds-space-ai-agent",
  description: "Ask IND's Space AI Agent",
  options: [
    { type: 3, name: "prompt", description: "What should the agent do?", required: true, max_length: 6000 },
    { type: 5, name: "privacy", description: "True means providers that do not train on your data", required: false },
    { type: 3, name: "model", description: "Model from the IND's Space D1 catalog", required: false, autocomplete: true }
  ]
};

const url = `https://discord.com/api/v10/applications/${process.env.DISCORD_APPLICATION_ID}/guilds/${process.env.DISCORD_GUILD_ID}/commands`;
const headers = {
  Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
  "Content-Type": "application/json"
};
const existingResponse = await fetch(url, { headers });
if (!existingResponse.ok) throw new Error(`Discord list returned ${existingResponse.status}: ${await existingResponse.text()}`);
const existing = (await existingResponse.json()).find((item) => item.name === command.name);
const response = await fetch(existing ? `${url}/${existing.id}` : url, {
  method: existing ? "PATCH" : "POST",
  headers: {
    ...headers
  },
  body: JSON.stringify(command)
});

if (!response.ok) throw new Error(`Discord returned ${response.status}: ${await response.text()}`);
console.log(`${existing ? "Updated" : "Registered"} /${command.name}`);
