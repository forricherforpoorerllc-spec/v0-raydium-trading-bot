import { expect, test } from '@playwright/test'

test('sitemap public pages have unique metadata, working internal links and fit 320px', async ({ page, request }) => {
  test.setTimeout(240_000)
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.status()).toBe(200)
  const xml = await sitemap.text()
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1])
  expect(urls.length).toBeGreaterThanOrEqual(38)
  expect(new Set(urls).size).toBe(urls.length)
  expect(urls.every(url => url.startsWith('https://solanalaunchtools.com/'))).toBe(true)

  const paths = new Set(urls.map(url => new URL(url).pathname))
  const titles = new Set<string>()
  const descriptions = new Set<string>()
  const linkedPublicPaths = new Set<string>()
  await page.setViewportSize({ width: 320, height: 850 })
  for (const url of urls) {
    const path = new URL(url).pathname
    const response = await page.goto(path, { waitUntil: 'domcontentloaded' })
    expect(response?.status(), path).toBe(200)
    await expect(page.getByRole('heading', { level: 1 }), path).toHaveCount(1)
    const title = await page.title()
    const description = await page.locator('meta[name="description"]').getAttribute('content')
    expect(title.length, path).toBeGreaterThan(15)
    expect(description?.length || 0, path).toBeGreaterThan(40)
    expect(titles.has(title), `Duplicate title: ${path}`).toBe(false)
    expect(descriptions.has(description!), `Duplicate description: ${path}`).toBe(false)
    titles.add(title)
    descriptions.add(description!)
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
    expect(new URL(canonical!).href, path).toBe(url)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path).toBe(true)
    for (const href of await page.locator('a[href^="/"]').evaluateAll(anchors => anchors.map(anchor => (anchor as HTMLAnchorElement).getAttribute('href') || ''))) {
      if (!href.startsWith('//') && !href.startsWith('/dashboard') && !href.startsWith('/api/')) {
        const destination = new URL(href, url).pathname
        if (destination !== '/') linkedPublicPaths.add(destination)
      }
    }
  }

  const absent = [...linkedPublicPaths].filter(path => !paths.has(path))
  for (const path of absent) {
    const response = await request.get(path, { maxRedirects: 3 })
    expect(response.status(), `Public link ${path}`).toBe(200)
  }
})
