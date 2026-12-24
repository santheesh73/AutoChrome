import type { LiveElement } from '../page-scripts'

const RISKY_WORDS = new RegExp(
  [
    // Money and orders
    String.raw`\b(?:buy|purchase|pay|payment|checkout|check out|place (?:\w+ )?order|order now|1-click|book now|book (?:a|this|my)|reserve|donate|transfer|withdraw|bid|upgrade|renew|start (?:\w+ )?trial|complete (?:\w+ )?(?:order|purchase|booking|payment))\b`,
    // Sending and publishing
    String.raw`\b(?:send|post|publish|tweet|reply all|submit|apply now|subscribe|unsubscribe)\b|^(?:reply|comment|share now)$`,
    // Deleting and accounts
    String.raw`\b(?:delete|remove|discard|erase|wipe|empty (?:\w+ )?(?:trash|bin|cart|folder|spam)|reset|revoke|terminate|uninstall|sign out|log ?out|deactivate|(?:close|cancel) (?:\w+ )?(?:subscription|order|account|booking))\b`,
    // Agreeing to something ("Accept all" and "Accept cookies" are only cookie banners)
    String.raw`\b(?:confirm|proceed|authori[sz]e|approve|accept(?! (?:all|\w* ?cookies)))\b|^i agree$|\bagree (?:and|&)`,
    // Other languages
    String.raw`\b(?:comprar|pagar|enviar|eliminar|borrar|confirmar|publicar|excluir|finalizar compra|acheter|payer|envoyer|supprimer|confirmer|commander|publier|kaufen|bezahlen|senden|bestellen|bestätigen|acquista|paga|invia|elimina|conferma)\b|löschen`,
    'खरीद|भुगतान|भेजें|हटाए|मिटाए|ऑर्डर करें|पुष्टि|जमा करें|बुक करें',
    'வாங்கு|வாங்க|செலுத்து|அனுப்பு|நீக்கு|அழி|உறுதி|சமர்ப்பி|కొను|చెల్లించ|పంపు|తొలగించ|നൽകുക|വാങ്ങ|അയയ്ക്ക|ಖರೀದಿ|ಕಳುಹಿಸ|কিনুন|পাঠান|মুছুন',
    '购买|購買|支付|付款|发送|發送|删除|刪除|提交|确认|確認|購入|送信|削除|注文|구매|결제|보내기|삭제|شراء|دفع|إرسال|حذف|تأكيد|купить|оплатить|отправить|удалить|подтвердить',
  ].join('|'),
  'i',
)

/** Returns the risky word if a button/link label looks like an irreversible action. */
export function riskyLabel(label: string | undefined): string | null {
  if (!label) return null
  const m = label.match(RISKY_WORDS)
  return m ? m[0] : null
}

const firstRisky = (texts: string[]) => {
  for (const t of texts) {
    const word = riskyLabel(t)
    if (word) return word
  }
  return null
}

/** Why clicking this element needs approval, judged from what it says right now. */
export function clickRisk(live: LiveElement): string | null {
  const word = firstRisky(live.texts)
  if (word) return `This looks like a "${word}" action, which may be hard to undo.`
  if (live.postsForm && !live.search) return 'This submits a form, which may be hard to undo.'
  if (live.kind === 'button' && !live.texts.length) return "This button has no readable name, so Spidy can't tell what it does."
  return null
}

/** Why pressing Enter on this element needs approval. Searching is the only thing let through. */
export function enterRisk(live: LiveElement): string | null {
  if (live.kind === 'none') return null
  if (live.kind === 'frame') return "The focus is inside an embedded frame Spidy can't read, so it can't tell what Enter will do."
  if (live.kind !== 'field') return clickRisk(live)
  const word = firstRisky(live.submitTexts)
  if (word) return `Pressing Enter here may trigger "${word}".`
  return live.search ? null : 'Pressing Enter here may send or submit what was typed.'
}
