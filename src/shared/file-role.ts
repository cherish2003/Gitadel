import type { FileRole } from '../contract';

/**
 * Classifies a file's role from its path when the backend does not provide one.
 * Order matters: the first matching rule wins.
 */
export function classifyRole(path: string, language = ''): FileRole {
  const p = path.toLowerCase();
  const name = p.slice(p.lastIndexOf('/') + 1);
  const original = path.slice(path.lastIndexOf('/') + 1);

  if (/(^|\/)(vendor|third_party|third-party|node_modules|bower_components)\//.test(p)) return 'vendored';
  if (/(^|\/)(__generated__|generated|gen)\//.test(p) || /\.(pb\.go|pb\.ts|g\.dart|generated\.\w+)$/.test(name) || /_pb2(_grpc)?\.py$/.test(name)) {
    return 'generated';
  }
  if (/\.min\.(js|css)$/.test(name) || /(^|\/)dist\//.test(p)) return 'generated';

  if (
    /(^|\/)(tests?|__tests__|spec|specs|e2e|cypress)\//.test(p) ||
    /\.(test|spec|e2e)\.[a-z0-9]+$/.test(name) ||
    /_test\.(go|py|rb|exs?)$/.test(name) ||
    /^test_.*\.py$/.test(name) ||
    // case-sensitive: FooTest.java / FooIT.java / FooSpec.kt, but not TypeSpec.java, Unit.java or Commit.java
    /[a-z0-9](Tests?|IT)\.(java|kt|cs|scala)$/.test(original) ||
    /[a-z0-9]Spec\.(kt|scala|groovy)$/.test(original)
  ) {
    if (!/\.(md|ya?ml|json)$/.test(name) || /\.(test|spec)\./.test(name)) return 'test';
  }

  if (
    /^(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|pnpm-workspace\.yaml|go\.mod|go\.sum|cargo\.toml|cargo\.lock|pyproject\.toml|requirements.*\.txt|pipfile(\.lock)?|poetry\.lock|pom\.xml|build\.gradle(\.kts)?|gemfile(\.lock)?|composer\.json|.*\.csproj|.*\.gemspec|mix\.exs)$/.test(
      name,
    )
  ) {
    return 'manifest';
  }

  if (
    /(^|\/)\.github\/workflows\//.test(p) ||
    /^(dockerfile|makefile|jenkinsfile|procfile|docker-compose.*\.ya?ml|turbo\.json|nx\.json|lerna\.json|\.gitlab-ci\.yml|azure-pipelines\.yml|bitbucket-pipelines\.yml)$/.test(name) ||
    /\.(dockerfile|mk|sh|ps1|bat|cmd)$/.test(name)
  ) {
    return 'build';
  }

  const isImage = /\.(png|jpe?g|gif|webp|ico|bmp|svg)$/.test(name);
  if (!isImage && (/\.(md|mdx|rst|adoc|txt)$/.test(name) || /^(license|licence|copying|authors|notice|changelog)(\..*)?$/.test(name))) {
    return 'docs';
  }

  if (isImage || /\.(woff2?|ttf|otf|eot|mp3|mp4|wav|ogg|webm|glb|gltf|fbx|obj|pdf|zip)$/.test(name)) return 'asset';

  if (
    /^\./.test(name) ||
    /\.(ya?ml|toml|ini|cfg|conf|properties|env|tf|tfvars|hcl)$/.test(name) ||
    /^(tsconfig.*\.json|jsconfig\.json|babel\.config\.\w+|webpack\.config\.\w+|vite\.config\.\w+|vitest\.config\.\w+|jest\.config\.\w+|rollup\.config\.\w+|tailwind\.config\.\w+|postcss\.config\.\w+|eslint\.config\.\w+|prettier\.config\.\w+|playwright\.config\.\w+|next\.config\.\w+|codeowners|settings\.json)$/.test(
      name,
    ) ||
    (name.endsWith('.json') && language !== 'TypeScript')
  ) {
    return 'config';
  }

  if (/(^|\/)docs?\//.test(p)) return 'docs';

  if (
    /^(main|index|app|server|program|__main__|application|lib|mod)\.[a-z0-9]+$/.test(name) &&
    /\.(ts|tsx|js|jsx|mjs|cjs|go|py|rs|java|kt|cs|rb|php|swift|dart|c|cc|cpp)$/.test(name)
  ) {
    return 'entry';
  }

  return 'source';
}
