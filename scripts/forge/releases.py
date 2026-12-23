"""Release asset commands per forge. Callers never name a forge CLI themselves."""


class GitHubReleases:
    def assets_command(self, repository, tag):
        """Prints a JSON object whose "assets" entries each carry a "name"."""
        return ["gh", "release", "view", tag, "--repo", repository, "--json", "assets"]

    def upload_command(self, repository, tag, paths):
        return ["gh", "release", "upload", tag, "--repo", repository, *paths]

    def download_command(self, repository, tag, folder, names):
        patterns = [arg for name in names for arg in ("--pattern", name)]
        return ["gh", "release", "download", tag, "--repo", repository,
                "--dir", folder, *patterns]


PROVIDERS = {"github": GitHubReleases}


def releases(forge):
    provider = PROVIDERS.get(forge)
    if provider is None:
        raise ValueError("unsupported release forge: " + repr(forge))
    return provider()
