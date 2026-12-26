/** Letters an English SMS can hold 160 of. Anything else, such as Hindi, makes it the 70-letter kind. */
const PLAIN = /^[\w @£$¥èéùìòÇØøÅåΔΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà\n\r]*$/;

/** How many SMS the phone company counts for this text. */
export function smsCount(text: string): number {
  const [one, many] = PLAIN.test(text) ? [160, 153] : [70, 67];
  return text.length <= one ? 1 : Math.ceil(text.length / many);
}

/** Opens the phone's own SMS app with the text filled in. iPhones want "&" where the standard says "?". */
export const smsLink = (phone: string, text: string, iphone: boolean) => `sms:+91${phone}${iphone ? "&" : "?"}body=${encodeURIComponent(text)}`;
