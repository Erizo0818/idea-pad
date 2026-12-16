// The part of marked's API that src/lib/markdown.ts uses. The whole file is in the marked package.
export type InlineParser = { parseInline(tokens: unknown[]): string }
export type LinkToken = { href: string; text: string; tokens: unknown[] }
export type ImageToken = { href: string; text: string }
export type BlockToken = { type: string; raw: string; text: string }

export type MarkedExtension = {
  gfm?: boolean
  breaks?: boolean
  /** A tokenizer that returns undefined makes no token, so the text is read as something else. */
  tokenizer?: { html?(src: string): undefined; tag?(src: string): undefined }
  renderer?: {
    link?(this: { parser: InlineParser }, token: LinkToken): string
    image?(token: ImageToken): string
  }
  extensions?: {
    name: string
    level: 'block'
    tokenizer(src: string): BlockToken | undefined
    renderer(token: BlockToken): string
  }[]
}

export class Marked {
  constructor(...extensions: MarkedExtension[])
  parse(source: string, options: { async: false }): string
}
