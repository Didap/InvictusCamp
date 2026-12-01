// The formatted text of a message (docs/spec.md, 3.7): what is kept, its words, its fields, its text version.
import { describe, expect, it } from 'vitest'
import { communicationSchema, messageTemplateSchema } from '#shared/schemas/communications'
import { convocationSendSchema } from '#shared/schemas/convocations'
import { fillMessageNodes, messageFieldValues, type MessageFieldValues } from '#shared/utils/message-fields'
import {
  cleanRichText,
  linkAddresses,
  parseRichText,
  plainNodes,
  richTextContent,
  richTextHtml,
  richTextPlain,
  safeHref,
  shownRichText,
} from '#shared/utils/rich-text'
import { communicationEmail, messageContent } from '../../server/emails/communications'

const SOME_ID = '00000000-0000-4000-8000-000000000001'
const ctx = { appUrl: 'http://localhost:3080' }
const fill = (html: string, values: MessageFieldValues) => richTextHtml(fillMessageNodes(parseRichText(html), values))

describe('what is kept', () => {
  it('the editor’s HTML stays as it is', () => {
    const html =
      '<h2>Titolo</h2><p>Ciao <strong>{nome}</strong>, <em>a</em> <u>presto</u> <s>ieri</s><br>riga</p><p></p>' +
      '<ul><li><p>uno</p><ol><li><p>sotto</p></li></ol></li><li><p>due &lt;3 &amp; tre</p></li></ul><hr>' +
      '<blockquote><p>detto</p></blockquote><p><a href="https://x.it/?a=1&amp;b=2">qui</a></p>'
    expect(cleanRichText(html)).toBe(html)
  })

  it('anything else goes, its words stay', () => {
    expect(cleanRichText('<p style="color:red" onclick="x()">Ciao <span class="a">tu</span></p>')).toBe(
      '<p>Ciao tu</p>',
    )
    expect(cleanRichText('<script>alert(1)</script><p>ok</p><style>p{}</style><!-- <p>no</p> -->')).toBe('<p>ok</p>')
    expect(cleanRichText('<p><img src=x onerror=alert(1)>foto</p><iframe src="//x"></iframe>')).toBe('<p>foto</p>')
    expect(cleanRichText('<p><a href="javascript:alert(1)">qui</a> <a>là</a></p>')).toBe('<p>qui là</p>')
    expect(cleanRichText('<p><a href="https://x.it" target="_blank" onclick=\'a()\'>qui</a></p>')).toBe(
      '<p><a href="https://x.it">qui</a></p>',
    )
    expect(cleanRichText('<h1>A</h1><div>b</div><div><b>c</b> <i>d</i></div>')).toBe(
      '<h2>A</h2><p>b</p><p><strong>c</strong> <em>d</em></p>',
    )
    expect(cleanRichText('2 < 3 <p &amp; <b>x')).toBe('<p>2 &lt; 3 &lt;p &amp; <strong>x</strong></p>')
    expect(cleanRichText('&#60;script&#62;<p>a</p>')).toBe('<p>&lt;script&gt;</p><p>a</p>')
  })

  it('crossed tags, lists without items and words between blocks end up well formed, and once is enough', () => {
    const tangled = [
      '<b>a<p>b</b>c</p>',
      '<ul>x<p>y</p></ul></li>',
      '<li>solo</li>',
      '<p>a<ul><li>b</p>c</ul>d',
      '<a href="https://a.it">a<a href="https://b.it">b</a></a>',
      '<p>a<hr>b</p>',
      '<blockquote>'.repeat(60) + 'x',
    ]
    for (const html of tangled) {
      const clean = cleanRichText(html)
      expect(cleanRichText(clean)).toBe(clean)
    }
    expect(cleanRichText('<ul>x<p>y</p></ul>')).toBe('<ul><li>x</li><li><p>y</p></li></ul>'.replace('</li><li>', ''))
    expect(cleanRichText('<a href="https://a.it">a<a href="https://b.it">b</a></a>')).toBe(
      '<p><a href="https://a.it">ab</a></p>',
    )
  })

  it('a line inside an item and the number a list starts from stay', () => {
    const html = '<ol start="3"><li><p>a</p><hr><p>b</p></li><li><p>c</p></li></ol>'
    expect(cleanRichText(html)).toBe(html)
    expect(richTextPlain(parseRichText(html))).toBe('3. a\n   ---\n   b\n4. c')
    expect(cleanRichText('<ol start="1"><li>a</li></ol><ul start="4"><li>b</li></ul>')).toBe(
      '<ol><li>a</li></ol><ul><li>b</li></ul>',
    )
  })

  it('a text that says nothing is empty, blank lines at the edges go', () => {
    expect(cleanRichText('<p></p><p> <strong> </strong><br></p>')).toBe('')
    expect(cleanRichText('<p></p><p>a</p><p></p><p>b</p><p></p>')).toBe('<p>a</p><p></p><p>b</p>')
  })

  it('is read in linear time', () => {
    const start = performance.now()
    for (const piece of ['<a', '<a "', '<!--', '<p>', '&#', '<b><p>', '</b>', '{nome'])
      cleanRichText(piece.repeat(8000))
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('in a page', () => {
  it('has its headings under those around it and its web links in a new tab, nothing else', () => {
    const html =
      '<h2>a</h2><h3 onclick="x">b</h3><p></p><p><a href="https://x.it">c</a> <a href="mailto:a@b.it">d</a> &lt;a </p>'
    expect(shownRichText(html)).toBe(
      '<h4>a</h4><h5>b</h5><p></p><p><a href="https://x.it" target="_blank" rel="noopener">c</a> <a href="mailto:a@b.it">d</a> &lt;a </p>',
    )
  })
})

describe('links', () => {
  it('web, email and phone addresses only, completed when the scheme is missing', () => {
    expect(safeHref(' https://x.it ')).toBe('https://x.it')
    expect(safeHref('invictuscamp.it/partecipa')).toBe('https://invictuscamp.it/partecipa')
    expect(safeHref('localhost:3080/x')).toBeNull()
    expect(safeHref('www.x.it:8080')).toBe('https://www.x.it:8080')
    expect(safeHref('info@x.it')).toBe('mailto:info@x.it')
    expect(safeHref('tel:+39353')).toBe('tel:+39353')
    expect(safeHref('mailto:a@b.it?subject=ciao mondo')).toBe('mailto:a@b.it?subject=ciao%20mondo')
    expect(safeHref('https://x.it/a b')).toBe('https://x.it/a%20b')
    for (const bad of [
      '',
      'ciao',
      'javascript:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html,x',
      '//x.it',
      '/a.bc',
      '#a',
    ]) {
      expect(safeHref(bad)).toBeNull()
    }
  })

  it('addresses written in the text are found, without the punctuation around them', () => {
    const linked = (text: string) => richTextHtml(linkAddresses([{ text }]))
    expect(linked('Vai su https://x.it/a?b=1, o (www.y.it).')).toBe(
      'Vai su <a href="https://x.it/a?b=1">https://x.it/a?b=1</a>, o (<a href="https://www.y.it">www.y.it</a>).',
    )
    expect(linked('https://x.it/{nome}.')).toBe('<a href="https://x.it/{nome}">https://x.it/{nome}</a>.')
  })
})

describe('addresses written in a text', () => {
  it('become links, but for the ones already in a link', () => {
    const nodes = linkAddresses(
      parseRichText('<p>Vai su <strong>www.x.it</strong> o <a href="https://y.it">www.z.it</a></p>'),
    )
    expect(richTextHtml(nodes)).toBe(
      '<p>Vai su <strong><a href="https://www.x.it">www.x.it</a></strong> o <a href="https://y.it">www.z.it</a></p>',
    )
  })
})

describe('words and fields', () => {
  it('the words alone, a line per block', () => {
    expect(richTextContent('<p>a <strong>b</strong></p><ul><li><p>c</p></li><li>d<br>e</li></ul>')).toBe('a b\nc\nd\ne')
  })

  it('a plain text becomes paragraphs, single line breaks stay', () => {
    expect(richTextHtml(plainNodes('Ciao,\r\n\r\n\nprima <riga>\nseconda riga  \n\n   \n'))).toBe(
      '<p>Ciao,</p><p>prima &lt;riga&gt;<br>seconda riga</p>',
    )
    expect(plainNodes(' \n')).toEqual([])
  })

  it('a field keeps its format, also half of it, and what it writes is never HTML', () => {
    const values = messageFieldValues('<b>Anna</b> & co', null)
    expect(fill('<p>Ciao <strong>{no</strong>me}, sei {sessione}</p>', values)).toBe(
      '<p>Ciao <strong>&lt;b&gt;Anna&lt;/b&gt; &amp; co</strong>, sei {sessione}</p>',
    )
  })

  it('without the name, also when it is in bold or starts the line', () => {
    const values = messageFieldValues('', null)
    expect(fill('<p>Ciao <strong>{nome}</strong>,<br><em>{nome}</em>, ti aspettiamo</p>', values)).toBe(
      '<p>Ciao,<br>Ti aspettiamo</p>',
    )
  })
})

describe('schemas', () => {
  const audience = { type: 'contacts' as const, groupIds: [], kinds: ['family' as const], contactIds: [] }

  it('clean the text, refuse an empty one, check the words whatever their format', () => {
    const parse = (body: string) => communicationSchema.safeParse({ subject: 'Ciao', body, audience })
    expect(parse('<p onclick="x">a</p>').data?.body).toBe('<p>a</p>')
    expect(parse('<hr>').error?.issues[0]).toMatchObject({ path: ['body'], message: 'Campo obbligatorio' })
    // A page opened before the editor sends a plain text.
    expect(parse('Ciao,\n\na < b\nfine').data?.body).toBe('<p>Ciao,</p><p>a &lt; b<br>fine</p>')
    expect(parse('<p><a href="https://x.it/{cognome}">a</a></p>').error?.issues[0]?.message).toContain('{cognome}')
    expect(parse('<p> </p>').error?.issues[0]).toMatchObject({ path: ['body'], message: 'Campo obbligatorio' })
    expect(parse('<p>[da <em>completare</em>]</p>').error?.issues[0]?.message).toContain('Completa [da completare]')
    expect(parse('<p>{<u>cognome</u>}</p>').error?.issues[0]?.message).toContain('{cognome} non si compila')
    const message = (text: string | null) =>
      convocationSendSchema.parse({ sessionId: SOME_ID, ids: [SOME_ID], message: text }).message
    expect(message('<p onclick="x">a</p>')).toBe('<p>a</p>')
    expect([message('<p> </p><hr>'), message(''), message(null)]).toEqual([null, null, null])
    expect(message('<p>Ciao {nome}, a {luogo}</p>')).toBe('<p>Ciao {nome}, a {luogo}</p>')
    expect(() => message('<p>{cognome}</p>')).toThrow('{cognome} non si compila')
    expect(messageTemplateSchema.parse({ name: 'a', subject: 'b', body: '<h1>c</h1>' }).body).toBe('<h2>c</h2>')
  })
})

describe('the email', () => {
  const body =
    '<p>Ciao <strong>Anna</strong>, www.x.it</p><p><a href="https://y.it/z">il sito</a> <a href="mailto:a@b.it">a@b.it</a></p>' +
    '<ol><li><p>uno</p><ul><li><p>sotto</p></li></ul></li><li><p>due</p></li></ol><blockquote><p>detto</p></blockquote><hr><p>fine</p>'

  it('has a text version with the addresses, the dashes and the numbers', () => {
    expect(richTextPlain(parseRichText(body))).toBe(
      'Ciao Anna, www.x.it\n\nil sito (https://y.it/z) a@b.it\n\n1. uno\n   - sotto\n2. due\n\n> detto\n\n---\n\nfine',
    )
  })

  it('never makes a link of a name', () => {
    const { body: text } = messageContent('Ciao', '<p>{nome}, www.x.it</p>', { nome: 'www.esca.it' })
    expect(text.html).toContain('>www.esca.it, <a href="https://www.x.it"')
  })

  it('has the HTML with its own styles, the addresses written in it as links, nothing unsafe', () => {
    const email = communicationEmail(ctx, {
      to: 'a@b.it',
      content: messageContent('Ciao', `${body}<p><script>x</script><img src=x onerror=y>&lt;b&gt;</p>`, {}),
    })
    expect(email.html).toContain('<strong>Anna</strong>')
    expect(email.html).toMatch(/<a href="https:\/\/www\.x\.it" style="[^"]+">www\.x\.it<\/a>/)
    expect(email.html).toMatch(/<a href="https:\/\/y\.it\/z" style="[^"]+">il sito<\/a>/)
    expect(email.html).toMatch(/<ol style="[^"]+"><li style="[^"]+"><p style="margin:0 0 6px">uno<\/p>/)
    expect(email.html).toContain('&lt;b&gt;')
    expect(email.html).not.toMatch(/<script|onerror|<b>/)
    expect(email.text).toContain('il sito (https://y.it/z)')
  })
})
