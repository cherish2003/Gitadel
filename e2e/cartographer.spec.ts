import { expect,test } from '@playwright/test';
test('offline Cartographer follows containment and import evidence, shows exact source and remembers bookmarks', async ({page}) => {
  await page.goto('/?preset=small');
  const open = async () => {
    await page.getByRole('button',{name:'Cartographer',exact:true}).click();
    await page.getByRole('button',{name:'Explore Gitadel source sample'}).click();
  };
  await open();
  const map = page.getByRole('dialog',{name:'Cartographer'});
  await map.getByRole('button',{name:'directory · src',exact:true}).click();
  await map.getByRole('button',{name:'directory · world',exact:true}).click();
  await map.getByRole('button',{name:'file · build.ts',exact:true}).click();
  await map.getByLabel('Relationship',{exact:true}).selectOption('imports');
  await expect(map.getByRole('list')).toContainText('inferred · static-resolution');
  await map.getByLabel('Search entities').fill('buildWorld');
  await map.getByRole('button',{name:'function · buildWorld · src/world/build.ts'}).click();
  await map.getByRole('button',{name:/src\/world\/build.ts · L/}).first().click();
  await expect(map.getByLabel('Cited source')).toContainText('export function buildWorld');
  await map.getByRole('button',{name:'Bookmark entity',exact:true}).click();
  await map.getByRole('button',{name:'Close',exact:true}).click();
  await open(); await map.getByLabel('Bookmarks').selectOption({label:'buildWorld'});
  await expect(map.getByRole('button',{name:'Remove bookmark'})).toBeVisible();
  await map.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByTestId('lens-complexity').click(); await expect(page.getByTestId('lens-complexity')).toHaveAttribute('aria-checked','true');
});
