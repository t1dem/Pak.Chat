import { describe, expect, it } from 'vitest'
import { linkPhotos } from '../src/main/chat/photos'
import { isPublicAddress } from '../src/main/web'
import { hideUnfinished, photoKey, readPhotoTitle, splitBlocks } from '../src/renderer/src/text'

describe('photos', () => {
  it('puts addresses in place of known names only', () => {
    const photos = { a1b2c3: 'https://x.org/1.jpg' }
    expect(linkPhotos('![A](photo:a1b2c3 "left") ![B](photo:zzzzzz)', photos)).toBe('![A](https://x.org/1.jpg "left") ![B](photo:zzzzzz)')
    expect(linkPhotos('![A](photo:a1b2', photos)).toBe('![A](photo:a1b2')
  })

  it('knows a found photo by the address that Markdown makes of it', () => {
    expect(photoKey('https://x.org/a%20b%5B1%5D.jpg?c=%7C&d=5%25')).toBe(photoKey('https://x.org/a b[1].jpg?c=|&d=5%'))
    expect(photoKey('https://x.org/1.jpg')).not.toBe(photoKey('https://x.org/1.jpg?said=secret'))
  })

  it('joins photos of one gallery and keeps different placements apart', () => {
    expect(splitBlocks('![a](https://x.org/1)\n\n![b](https://x.org/2)\n\nText')).toHaveLength(2)
    expect(splitBlocks('![a](https://x.org/1 "left")\n\n![b](https://x.org/2 "right")')).toHaveLength(2)
  })

  it('tells a placement from a caption', () => {
    expect(readPhotoTitle('')).toEqual({ place: '', caption: '' })
    expect(readPhotoTitle('right')).toEqual({ place: 'right', caption: '' })
    expect(readPhotoTitle('left | iPhone Air')).toEqual({ place: 'left', caption: 'iPhone Air' })
    expect(readPhotoTitle('left bank')).toEqual({ place: '', caption: 'left bank' })
  })

  it('hides a gallery until the text after it begins', () => {
    expect(hideUnfinished('Text\n\n![a](https://x.org/1)\n![b](htt')).toBe('Text')
    expect(hideUnfinished('![a](https://x.org/1)\n\nText')).toBe('![a](https://x.org/1)\n\nText')
    expect(hideUnfinished('Text\n\n')).toBe('Text\n\n')
  })

  it('keeps the home network out of reach', () => {
    for (const address of ['127.0.0.1', '192.168.1.1', '10.1.2.3', '169.254.1.1', '::1', 'fd00::1', '::ffff:10.0.0.1']) expect(isPublicAddress(address)).toBe(false)
    for (const address of ['93.184.216.34', '2606:2800:220:1::1']) expect(isPublicAddress(address)).toBe(true)
  })
})
