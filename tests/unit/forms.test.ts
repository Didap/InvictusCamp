// The rules of the forms the administration builds: conditions, kinds of answer, how answers read, what happens
// to conditions and options when the form changes.
import { describe, expect, it } from 'vitest'
import { FORMS, changedTexts, formText, memberContext, upgradeForm } from '../../shared/content/forms'
import { formQuestionSchema, formSaveSchema } from '../../shared/schemas/questionnaires'
import {
  FORM_KEYS,
  MEMBER_FORMS,
  type FormCondition,
  type FormContent,
  type FormQuestion,
  type FormSection,
  type MemberFormKey,
} from '../../shared/types/forms'
import {
  OTHER,
  answerProblem,
  conditionMet,
  conditionProblems,
  conditionText,
  dependantsOf,
  displayAnswer,
  fitAnswer,
  formQuestions,
  keepsAnswers,
  optionOf,
  pruneConditions,
  renameSource,
  restoreConditions,
  upgradeContent,
  visibleSections,
} from '../../shared/utils/forms'

const when = (question: string, op: FormCondition['rules'][number]['op'], ...values: string[]): FormCondition => ({
  match: 'all',
  rules: [{ question, op, ...(values.length ? { values } : {}) }],
})
const section = (...questions: FormQuestion[]): FormSection[] => [{ id: 's', title: 'Sezione', questions }]
const shown = (sections: FormSection[], answers: Parameters<typeof visibleSections>[1], context = {}) =>
  formQuestions(visibleSections(sections, answers, context)).map(question => question.id)

const car: FormQuestion = { id: 'car', label: 'Venite in auto?', type: 'boolean' }
const seats: FormQuestion = { id: 'seats', label: 'Posti', type: 'number', showIf: when('car', 'is', 'true') }
const trailer: FormQuestion = { id: 'trailer', label: 'Rimorchio', type: 'text', showIf: when('seats', 'atLeast', '5') }

describe('conditions', () => {
  it('compares every kind of answer', () => {
    const known = { yes: true, pick: 'a', many: ['a', `${OTHER}x`], n: 4, blank: '' }
    const met = (...args: Parameters<typeof when>) => conditionMet(when(...args), known)
    expect(met('yes', 'is', 'true')).toBe(true)
    expect(met('yes', 'is', 'false')).toBe(false)
    expect(met('pick', 'is', 'b', 'a')).toBe(true)
    expect(met('pick', 'not', 'b')).toBe(true)
    expect(met('many', 'is', OTHER)).toBe(true)
    expect(met('many', 'not', 'a')).toBe(false)
    expect(met('n', 'is', '4')).toBe(true)
    expect(met('n', 'atLeast', '4')).toBe(true)
    expect(met('n', 'atMost', '3')).toBe(false)
    expect(met('n', 'answered')).toBe(true)
    expect(met('blank', 'empty')).toBe(true)
    // Not answered is neither an answer nor another one.
    expect(met('nothing', 'is', 'a')).toBe(false)
    expect(met('nothing', 'not', 'a')).toBe(false)
    expect(met('nothing', 'atMost', '3')).toBe(false)
    expect(met('nothing', 'empty')).toBe(true)
  })

  it('takes all the rules, or at least one', () => {
    const rules = [...when('a', 'is', '1').rules, ...when('b', 'is', '1').rules]
    expect(conditionMet({ match: 'all', rules }, { a: 1 })).toBe(false)
    expect(conditionMet({ match: 'any', rules }, { a: 1 })).toBe(true)
    expect(conditionMet({ match: 'all', rules: [] }, {})).toBe(true)
  })

  it('hides in a chain: the answer to a hidden question counts as not given', () => {
    const form = section(car, seats, trailer)
    expect(shown(form, {})).toEqual(['car'])
    expect(shown(form, { car: true, seats: 6 })).toEqual(['car', 'seats', 'trailer'])
    expect(shown(form, { car: true, seats: 4 })).toEqual(['car', 'seats'])
    expect(shown(form, { car: false, seats: 6 })).toEqual(['car'])
  })

  it('hides sections, options, and a choice left without options', () => {
    const menu: FormQuestion = {
      id: 'menu',
      label: 'Menu',
      type: 'select',
      options: [{ id: 'kids', label: 'Bimbi', showIf: when('@kind', 'is', 'young') }],
    }
    const form: FormSection[] = [{ id: 's', title: 'S', showIf: when('@kind', 'answered'), questions: [car, menu] }]
    expect(shown(form, {})).toEqual([])
    expect(shown(form, {}, { '@kind': 'adult' })).toEqual(['car'])
    expect(shown(form, {}, { '@kind': 'young' })).toEqual(['car', 'menu'])
    expect(shown([{ ...form[0]!, questions: [{ ...menu, other: true }] }], {}, { '@kind': 'adult' })).toEqual(['menu'])
  })

  it('says what does not work, and takes out only the rules that cannot work any more', () => {
    expect(conditionProblems(section(car, seats, trailer), [])).toEqual([])
    expect(conditionProblems(section(seats, car), [])).toHaveLength(1)
    expect(conditionProblems(section(car, { ...seats, showIf: when('car', 'is') }), [])).toHaveLength(1)
    expect(conditionProblems(section(car, { ...seats, showIf: when('car', 'atLeast', '1') }), [])).toHaveLength(1)
    expect(conditionProblems(section({ ...car, showIf: when('car', 'is', 'true') }), [])).toHaveLength(1)

    // Moved before its question: it stays, moving it back fixes it.
    expect(pruneConditions(section(seats, car), []).pruned).toBe(0)
    // Its question gone, or one of its options.
    const { sections, pruned } = pruneConditions(section(seats, trailer), [])
    expect(pruned).toBe(1)
    expect(formQuestions(sections)[0]!.showIf).toBeUndefined()
    const pick: FormQuestion = { id: 'pick', label: 'Scelta', type: 'select', options: [optionOf('a'), optionOf('b')] }
    const after = pruneConditions(
      section(pick, { ...car, showIf: when('pick', 'is', 'a', 'c') }, { ...seats, showIf: when('pick', 'is', 'c') }),
      [],
    )
    expect(formQuestions(after.sections)[1]!.showIf).toEqual(when('pick', 'is', 'a'))
    expect(formQuestions(after.sections)[2]!.showIf).toBeUndefined()
    expect(dependantsOf('car', section(car, seats, trailer))).toBe(1)
  })

  it('reads in words', () => {
    const condition: FormCondition = {
      match: 'any',
      rules: [...when('car', 'is', 'true').rules, ...when('seats', 'atLeast', '5').rules],
    }
    const by = (id: string) => [car, seats].find(question => question.id === id)
    expect(conditionText(condition, by)).toBe('«Venite in auto?» è «Sì» oppure «Posti» è almeno 5')
  })

  it('knows the age of a member', () => {
    expect(memberContext({ birthDate: '' })).not.toHaveProperty('@age')
    expect(memberContext({ birthDate: '2000-01-01' })['@age']).toBeGreaterThan(20)
  })
})

describe('a question taken out and put back', () => {
  it('finds again the conditions that read it, but those changed meanwhile', () => {
    const reads: FormCondition = { match: 'all', rules: [{ question: 'dog', op: 'is', values: ['true'] }] }
    const dog: FormQuestion = { id: 'dog', label: 'Cane', type: 'boolean' }
    const before: FormSection[] = [
      {
        id: 'a',
        title: 'A',
        questions: [
          dog,
          { id: 'name', label: 'Nome', type: 'text', showIf: reads },
          {
            id: 'size',
            label: 'Taglia',
            type: 'select',
            options: [optionOf('S'), { ...optionOf('L'), showIf: reads }],
          },
        ],
      },
      { id: 'b', title: 'B', showIf: reads, questions: [{ id: 'q', label: 'Q', type: 'text', showIf: reads }] },
    ]
    const without = before.map(section => ({ ...section, questions: section.questions.filter(q => q.id !== 'dog') }))
    const { sections: after } = pruneConditions(without, [])
    const back = [{ ...after[0]!, questions: [dog, ...after[0]!.questions] }, after[1]!]
    expect(restoreConditions(back, before, after)).toEqual(before)

    const own: FormCondition = { match: 'all', rules: [{ question: 'size', op: 'answered' }] }
    const changed = [back[0]!, { ...back[1]!, questions: [{ ...back[1]!.questions[0]!, showIf: own }] }]
    const restored = restoreConditions(changed, before, after)
    expect(restored[1]!.showIf).toEqual(reads)
    expect(restored[1]!.questions[0]!.showIf).toEqual(own)
  })
})

describe('a multiple choice with a least', () => {
  const choice: FormQuestion = {
    id: 'c',
    label: 'C',
    type: 'multiselect',
    min: 3,
    options: [optionOf('a'), optionOf('b'), { ...optionOf('none'), alone: true }],
  }

  it('asks no more than what it shows, and what stands alone does not count', () => {
    expect(answerProblem({ ...choice, options: [optionOf('a')] }, ['a'])).toBeNull()
    expect(answerProblem(choice, ['a', 'b'])).toBeNull()
    expect(answerProblem(choice, ['a'])).toBe('Scegline almeno 2')
    expect(answerProblem(choice, ['none'])).toBeNull()
    expect(formQuestionSchema.safeParse(choice).success).toBe(false)
    expect(formQuestionSchema.safeParse({ ...choice, min: 2 }).success).toBe(true)
  })
})

describe('a question under another id', () => {
  it('takes along the conditions of sections, questions and options that read it', () => {
    const reads = (question: string): FormCondition => ({ match: 'all', rules: [{ question, op: 'answered' }] })
    const form: FormSection[] = [
      { id: 'a', title: 'A', questions: [{ id: 'old', label: 'Prima', type: 'text' }] },
      {
        id: 'b',
        title: 'B',
        showIf: reads('old'),
        questions: [
          {
            id: 'q',
            label: 'Q',
            type: 'select',
            options: [optionOf('x'), { ...optionOf('y'), showIf: reads('old') }],
            showIf: { match: 'any', rules: [...reads('old').rules, ...reads('@adults').rules] },
          },
        ],
      },
    ]
    const [first, second] = renameSource(form, 'old', 'new')
    expect(first).toEqual(form[0])
    expect(second!.showIf).toEqual(reads('new'))
    expect(second!.questions[0]!.options![1]!.showIf).toEqual(reads('new'))
    expect(second!.questions[0]!.showIf!.rules.map(rule => rule.question)).toEqual(['new', '@adults'])
    expect(renameSource(form, 'other', 'new')).toEqual(form)
  })
})

describe('answers', () => {
  const many: FormQuestion = {
    id: 'many',
    label: 'Cosa vi serve?',
    type: 'multiselect',
    options: [optionOf('a'), optionOf('b'), optionOf('c'), { id: 'none', label: 'Niente', alone: true }],
    other: true,
    min: 2,
    max: 3,
  }

  it('checks multiple choices: how many, alone, «Altro»', () => {
    expect(answerProblem(many, ['a'])).toBe('Scegline almeno 2')
    expect(answerProblem(many, ['a', 'b'])).toBeNull()
    expect(answerProblem(many, ['a', 'b', 'c', `${OTHER}x`])).toBe('Scegline al massimo 3')
    expect(answerProblem(many, ['none'])).toBeNull()
    expect(answerProblem(many, ['none', 'a'])).toBe('«Niente» va scelto da solo')
    expect(answerProblem(many, ['a', OTHER])).toBe('Scrivi la risposta accanto a «Altro»')
    expect(answerProblem(many, ['a', 'zzz'])).toBe('Risposta non valida')
    expect(answerProblem({ ...many, other: false }, ['a', `${OTHER}x`])).toBe('Risposta non valida')
    // As it is kept: one «Altro», each option once.
    expect(answerProblem(many, [`${OTHER}x`, `${OTHER}y`])).toBe('Scegline almeno 2')
    expect(answerProblem(many, ['a', 'a'])).toBe('Scegline almeno 2')
  })

  it('takes several answers in a menu, as a multiple choice', () => {
    const menu = { id: 'q', label: 'Q', options: [optionOf('a'), optionOf('b')], menu: true }
    expect(formQuestionSchema.parse({ ...menu, type: 'multiselect' })).toMatchObject({
      type: 'multiselect',
      menu: true,
    })
    // A menu of one answer is a kind of its own.
    expect(formQuestionSchema.parse({ ...menu, type: 'dropdown' })).not.toHaveProperty('menu')
    expect(formQuestionSchema.parse({ ...menu, type: 'multiselect', menu: false })).not.toHaveProperty('menu')
    expect(answerProblem({ ...many, menu: true }, ['a'])).toBe('Scegline almeno 2')
    expect(fitAnswer({ ...many, menu: true }, 'b')).toEqual(['b'])
  })

  it('reads one choice as several and the other way round', () => {
    expect(fitAnswer(many, 'b')).toEqual(['b'])
    expect(fitAnswer({ ...many, type: 'dropdown' }, ['b'])).toBe('b')
    expect(fitAnswer({ ...many, type: 'dropdown' }, ['a', 'b'])).toBeUndefined()
    expect(fitAnswer(many, ['c', 'gone', 'a'])).toEqual(['a', 'c'])
    expect(keepsAnswers({ type: 'select' }, { type: 'multiselect' })).toBe(true)
    expect(keepsAnswers({ type: 'text' }, { type: 'date' })).toBe(false)
    // A text to read has no answers; a question that becomes one leaves its own.
    expect(keepsAnswers({ type: 'info' }, { type: 'text' })).toBe(true)
    expect(keepsAnswers({ type: 'text' }, { type: 'info' })).toBe(false)
    const scale = (max: number): FormQuestion => ({ id: 's', label: 'S', type: 'scale', scale: { min: 1, max } })
    expect(keepsAnswers(scale(5), scale(5))).toBe(true)
    expect(keepsAnswers(scale(5), scale(10))).toBe(false)
  })

  it('shows the labels, also of options taken out', () => {
    const retired = { ...many, retiredOptions: [{ id: 'old', label: 'Vecchia' }] }
    expect(displayAnswer(retired, ['old', `${OTHER}kiwi`])).toBe('Vecchia, Altro: kiwi')
    expect(displayAnswer({ id: 'd', label: 'D', type: 'date' }, '2027-06-01')).toMatch(/2027/)
    expect(displayAnswer({ id: 's', label: 'S', type: 'scale', scale: { min: 0, max: 10 } }, 0)).toBe('0 su 10')
    expect(displayAnswer({ id: 'b', label: 'B', type: 'boolean' }, false)).toBe('No')
    expect(displayAnswer(many, [])).toBeNull()
  })
})

describe('the one form the cards had, copied into the three', () => {
  const rule = (question: string, value: string) => ({ question, op: 'is' as const, values: [value] })
  const only = (...rules: ReturnType<typeof rule>[]): FormCondition => ({ match: 'all', rules })
  const guest = FORMS.youngWithCondition.content.sections
  const [details, info] = [guest[0]!, guest[1]!]
  const text = (id: string, showIf?: FormCondition): FormQuestion => ({
    id,
    label: id,
    type: 'text',
    ...(showIf ? { showIf } : {}),
  })
  const before: FormContent = {
    sections: [
      { ...details, showIf: only(rule('@withCondition', 'true')) },
      {
        ...info,
        questions: [
          ...info.questions,
          text('school', only(rule('@kind', 'young'))),
          text('teacher', { match: 'any', rules: [rule('@kind', 'adult'), { question: 'school', op: 'answered' }] }),
          text('aunt', only(rule('@kind', 'adult'), rule('@relationship', 'aunt_uncle'))),
          text('mobilityNotes', { match: 'all', rules: [{ question: 'mobility', op: 'answered' }] }),
        ],
      },
      {
        id: 'young',
        title: 'Ragazzi',
        showIf: only(rule('@kind', 'young')),
        questions: [
          {
            ...text('shirt'),
            type: 'select',
            options: [
              optionOf('S'),
              optionOf('M'),
              { ...optionOf('XL'), showIf: only(rule('@withCondition', 'true')) },
            ],
          },
        ],
      },
    ],
    retired: [text('old')],
    texts: {
      firstName: { label: 'Il nome' },
      relationship: { label: 'Parentela' },
      kind: { label: 'È' },
      hasDisability: { label: 'Patologia?' },
    },
  }
  const of = (key: MemberFormKey) => {
    const form = upgradeForm(key, structuredClone(before))
    return {
      form,
      ids: formQuestions(form.sections).map(question => question.id),
      question: (id: string) => formQuestions(form.sections).find(question => question.id === id)!,
    }
  }
  const INFO = ['allergies', 'diet', 'infoNotes']

  it('keeps in each what its group saw, without the conditions that told the groups apart', () => {
    const adults = of('adults')
    expect(adults.ids).toEqual([...INFO, 'teacher', 'aunt'])
    expect(adults.question('teacher').showIf).toBeUndefined()
    expect(adults.question('aunt').showIf).toEqual(only(rule('@relationship', 'aunt_uncle')))

    const young = of('youngWithCondition')
    expect(young.ids).toEqual([
      ...details.questions.map(q => q.id),
      ...INFO,
      'school',
      'teacher',
      'mobilityNotes',
      'shirt',
    ])
    expect(young.form.sections.map(section => section.showIf)).toEqual([undefined, undefined, undefined])
    expect(young.question('teacher').showIf).toEqual({ match: 'any', rules: [{ question: 'school', op: 'answered' }] })
    expect(young.question('shirt').options!.map(option => option.id)).toEqual(['S', 'M', 'XL'])
    expect(young.question('shirt').options!.every(option => !option.showIf)).toBe(true)

    const sibling = of('youngWithoutCondition')
    expect(sibling.ids).toEqual([...INFO, 'school', 'teacher', 'shirt'])
    expect(sibling.question('shirt').options!.map(option => option.id)).toEqual(['S', 'M'])
  })

  it('saves as it is, keeps the words of the fields it has, and changes once', () => {
    for (const key of MEMBER_FORMS) {
      const { form } = of(key)
      const result = formSaveSchema.safeParse({ key, revision: 1, sections: form.sections, texts: form.texts })
      expect(result.error?.issues ?? [], key).toEqual([])
      expect(form.retired.map(question => question.id)).toEqual(['old'])
      expect(upgradeForm(key, form)).toEqual(form)
    }
    expect(Object.keys(of('adults').form.texts)).toEqual(['firstName', 'relationship'])
    expect(Object.keys(of('youngWithCondition').form.texts)).toEqual(['firstName'])
  })

  it('never loses a question the code reads', () => {
    const hidden: FormContent = {
      ...before,
      sections: [{ ...info, showIf: only(rule('@kind', 'young')), questions: [...info.questions, text('shoe')] }],
    }
    const { sections } = upgradeForm('adults', hidden)
    expect(sections.map(section => section.showIf)).toEqual([undefined])
    expect(formQuestions(sections).map(question => question.id)).toEqual(INFO)
  })
})

describe('the form', () => {
  it('starts valid, every one, with every lock among its questions', () => {
    for (const key of FORM_KEYS) {
      const { content, locks } = FORMS[key]
      const result = formSaveSchema.safeParse({ key, revision: 0, sections: content.sections })
      expect(result.error?.issues ?? [], key).toEqual([])
      // What is saved is what the code has: nothing of the starting form is lost on the way.
      expect(result.data!.sections).toEqual(content.sections)
      const ids = formQuestions(content.sections).map(question => question.id)
      for (const id of Object.keys(locks)) expect(ids).toContain(id)
    }
  })

  it('keeps only what the kind of answer uses', () => {
    const parsed = formQuestionSchema.parse({
      id: 'q',
      label: ' Domanda ',
      type: 'number',
      help: '',
      options: [optionOf('a'), optionOf('b')],
      other: true,
      min: 0,
      scale: { min: 1, max: 5 },
      showIf: { match: 'all', rules: [] },
    })
    expect(parsed).toEqual({ id: 'q', label: 'Domanda', type: 'number', min: 0 })
    const twice = {
      id: 'q',
      label: 'D',
      type: 'select',
      options: [
        { id: 'a', label: 'Sì' },
        { id: 'b', label: ' sì ' },
      ],
    }
    expect(formQuestionSchema.safeParse(twice).success).toBe(false)
    const other = { id: 'q', label: 'D', type: 'select', options: [{ id: `${OTHER}x`, label: 'X' }, optionOf('b')] }
    expect(formQuestionSchema.safeParse(other).success).toBe(false)
    expect(formQuestionSchema.safeParse({ ...twice, options: [optionOf('a')] }).success).toBe(false)
    expect(formQuestionSchema.safeParse({ ...twice, options: [optionOf('a')], other: true }).success).toBe(true)
  })

  it('takes a link to a page of the gestionale or to the web, and the explanation of an option', () => {
    const url = (value: string) => {
      const result = formQuestionSchema.safeParse({
        id: 'q',
        label: 'D',
        type: 'text',
        link: { label: 'Clicca qui', url: value },
      })
      return result.success ? result.data.link!.url : null
    }
    expect(url('/privacy')).toBe('/privacy')
    expect(url('/famiglia/documenti?x=1#y')).toBe('/famiglia/documenti?x=1#y')
    expect(url('www.invictuscamp.it/privacy')).toBe('https://www.invictuscamp.it/privacy')
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://u:p@a.it', '']) {
      expect(url(bad), bad).toBeNull()
    }
    for (const bad of ['', '/con spazi', 'javascript:alert(1)']) {
      const link = { label: 'Clicca qui', url: bad }
      const [issue] = formQuestionSchema.safeParse({ id: 'q', label: 'D', type: 'text', link }).error!.issues
      expect(issue!.message, bad).toMatch(/^Scrivi /)
    }
    // Not a page of this site: another one, with its protocol like any other address.
    expect(url('//evil.it')).toBe('https://evil.it/')
    expect(url('/\\evil.it')).toBe('https://evil.it/')
    const option = { id: 'a', label: 'Sì', description: '  Spiegazione ' }
    const parsed = formQuestionSchema.parse({ id: 'q', label: 'D', type: 'select', options: [option, optionOf('b')] })
    expect(parsed.options![0]).toEqual({ id: 'a', label: 'Sì', description: 'Spiegazione' })
    expect(
      formQuestionSchema.safeParse({ id: 'q', label: 'D', type: 'text', link: { label: '', url: '/x' } }).success,
    ).toBe(false)
  })

  it('reads a form saved when the options were texts', () => {
    const old = {
      sections: [
        { id: 's', title: 'S', questions: [{ id: 'q', label: 'Q', type: 'select' as const, options: ['Sì'] }] },
      ],
      retired: [{ id: 'r', label: 'R', type: 'multiselect' as const, options: ['a'] }],
    }
    const content = upgradeContent(old)
    expect(content.sections[0]!.questions[0]!.options).toEqual([{ id: 'Sì', label: 'Sì' }])
    expect(content.retired[0]!.options).toEqual([{ id: 'a', label: 'a' }])
    expect(content.texts).toEqual({})
    // Once upgraded it stays as it is.
    expect(upgradeContent(content)).toEqual(content)
  })

  it('keeps only the words that changed', () => {
    const name = formText('family', undefined, 'name')
    expect(changedTexts('family', { name: { ...name } })).toEqual({})
    const texts = changedTexts('family', { name: { label: 'Cognome', help: '' }, phone: { label: 'Telefono' } })
    expect(texts).toEqual({ name: { label: 'Cognome' } })
    expect(formText('family', texts, 'name')).toEqual({ label: 'Cognome' })
    const wrong = { key: 'family', revision: 0, sections: FORMS.family.content.sections, texts: { x: { label: 'X' } } }
    expect(formSaveSchema.safeParse(wrong).success).toBe(false)
  })
})
