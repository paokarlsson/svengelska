/**
 * Appens server: en liten Cloudflare-worker som håller nycklarna till Claude
 * och ElevenLabs, så att ingen behöver klistra in en egen.
 *
 * Det är samma worker som The Driver använder (`worker/` i repot `the-driver`).
 * Appen bygger sina anrop precis som förut och skickar dem dit i stället för
 * till Anthropic och ElevenLabs; workern lägger på nyckeln och skickar vidare.
 * Instruktionerna och scheman ligger kvar här i appen.
 *
 * Workern svarar bara sidor på den här appens adress, släpper bara igenom
 * modellerna appen använder, och har en dagsbudget. När den är slut svarar den
 * 429 till midnatt (UTC) — se `spent` i `list-write-error.ts`.
 *
 * Appen har inga egna nycklar. Ljudklipp som bara finns i webbläsaren kan
 * skickas upp till servern (`Voice.upload()`).
 *
 * Tom adress stänger av servern. Då skriver appen inga nya listor och
 * webbläsaren läser upp orden med sin egen röst.
 */
export const BACKEND_URL: string = 'https://the-driver-voice.passanger-voice.workers.dev';

/** Namnet workern känner appen under: det avgör tak, budget och var ljudet lagras. */
const APP = 'svengelska';

/** Dit Anthropics SDK pekas om. SDK:n lägger själv på `/v1/messages`. */
export const CLAUDE_URL = `${BACKEND_URL}/claude/${APP}`;

/** Dit anropen till ElevenLabs går. Samma sökvägar som hos ElevenLabs själva. */
export const VOICE_URL = `${BACKEND_URL}/tts/${APP}`;

/**
 * Det som står i nyckelns ställe när anropen går via servern. SDK:n kräver en
 * nyckel för att alls skicka något; workern kastar den och lägger på den riktiga.
 */
export const VIA_BACKEND = 'via-backend';

/** Vad workern kallar felet när dagsbudgeten är slut. */
export const BUDGET_ERROR = 'budget_error';
